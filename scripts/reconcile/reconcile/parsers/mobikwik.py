"""Parser for MobiKwik Wallet PDF statements."""

from __future__ import annotations

import hashlib
import re
from datetime import datetime
from pathlib import Path

from pypdf import PdfReader

from reconcile.models import RawEntry, StatementSummary

_ROW_START_RE = re.compile(r"^(\d{2}-\d{2}-\d{4})\s+(.*)$")
_AMT_BAL_RE = re.compile(r"([+\-])\s*Rs\.?\s*([\d,]+(?:\.\d+)?)\s+Rs\.?\s*([\d,]+(?:\.\d+)?)\s*$")
_PERIOD_RE = re.compile(r"Transaction statement for\s+(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})", re.I)
_CUR_BAL_RE = re.compile(r"Current Wallet Balance\s+Rs\.?\s*([\d,]+(?:\.\d+)?)", re.I)
_TOTAL_SPENT_RE = re.compile(r"Total Money Spent\s+Rs\.?\s*([\d,]+(?:\.\d+)?)", re.I)


def _extract_text(path: Path, password: str | None = None) -> str:
    reader = PdfReader(str(path))
    if reader.is_encrypted and password:
        reader.decrypt(password)
    return "\n".join(page.extract_text() or "" for page in reader.pages)


def is_mobikwik_pdf(path: Path) -> bool:
    if path.suffix.lower() != ".pdf":
        return False
    try:
        reader = PdfReader(str(path))
        if reader.is_encrypted:
            return False
        first = reader.pages[0].extract_text() or ""
    except Exception:
        return False
    return "Current Wallet Balance" in first and "Transaction Summary" in first


def parse_mobikwik_pdf(path: Path, source_id: str, password: str | None = None) -> tuple[list[RawEntry], StatementSummary]:
    text = _extract_text(path, password=password)
    flat = re.sub(r"\s+", " ", text)

    period_start: str | None = None
    period_end: str | None = None
    m_period = _PERIOD_RE.search(flat)
    if m_period:
        period_start, period_end = m_period.group(1), m_period.group(2)

    cur_bal: float | None = None
    m_bal = _CUR_BAL_RE.search(flat)
    if m_bal:
        cur_bal = round(float(m_bal.group(1).replace(",", "")), 2)

    # Collapse multi-line rows between DD-MM-YYYY boundaries
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    raw_blocks: list[tuple[str, str]] = []
    cur_date: str | None = None
    cur_parts: list[str] = []

    skip_prefixes = (
        "ACCOUNT DETAILS",
        "Transaction statement for",
        "This includes all wallet",
        "Number Of Transactions",
        "Total Money Spent",
        "*excluding bank",
        "Current Wallet Balance",
        "*as on date",
        "Transaction Summary",
        "Date Transaction Details",
        "Page ",
    )

    for line in lines:
        if any(line.startswith(p) for p in skip_prefixes):
            continue
        m_start = _ROW_START_RE.match(line)
        if m_start:
            if cur_date and cur_parts:
                raw_blocks.append((cur_date, " ".join(cur_parts)))
            cur_date = m_start.group(1)
            cur_parts = [m_start.group(2)]
            if _AMT_BAL_RE.search(cur_parts[0]):
                raw_blocks.append((cur_date, cur_parts[0]))
                cur_date = None
                cur_parts = []
        elif cur_date is not None:
            cur_parts.append(line)
            joined = " ".join(cur_parts)
            if _AMT_BAL_RE.search(joined):
                raw_blocks.append((cur_date, joined))
                cur_date = None
                cur_parts = []

    if cur_date and cur_parts:
        raw_blocks.append((cur_date, " ".join(cur_parts)))

    entries: list[RawEntry] = []
    for idx, (d_str, body) in enumerate(raw_blocks, start=1):
        m_ab = _AMT_BAL_RE.search(body)
        if not m_ab:
            continue
        sign, amt_s, bal_s = m_ab.group(1), m_ab.group(2), m_ab.group(3)
        narration = re.sub(r"\s+", " ", body[: m_ab.start()]).strip()
        if not narration:
            continue
        date = datetime.strptime(d_str, "%d-%m-%Y").strftime("%Y-%m-%d")
        amt = round(float(amt_s.replace(",", "")), 2)
        bal = round(float(bal_s.replace(",", "")), 2)
        direction = "credit" if sign == "+" else "debit"

        payload = f"{source_id}|{date}|{direction}|{amt:.2f}|{bal:.2f}|{narration.upper()}|{idx}"
        entries.append(
            RawEntry(
                entry_id=f"mk-{hashlib.sha1(payload.encode()).hexdigest()[:12]}",
                source_id=source_id,
                date=date,
                amount=amt,
                direction=direction,
                narration=narration,
                origin_file=path.name,
                origin_parser="mobikwik_pdf",
                running_balance=bal,
            )
        )

    dates = sorted(e.date for e in entries)
    opening_bal: float | None = None
    if entries and entries[0].running_balance is not None:
        first_e = entries[0]
        opening_bal = round(
            first_e.running_balance + first_e.amount if first_e.direction == "debit" else first_e.running_balance - first_e.amount,
            2,
        )
    closing_bal = cur_bal if cur_bal is not None else (entries[-1].running_balance if entries else None)
    summary = StatementSummary(
        source_id=source_id,
        origin_file=path.name,
        origin_parser="mobikwik_pdf",
        opening_balance=opening_bal,
        closing_balance=closing_bal,
        total_debits=round(sum(e.amount for e in entries if e.direction == "debit"), 2),
        total_credits=round(sum(e.amount for e in entries if e.direction == "credit"), 2),
        row_count=len(entries),
        period_start=period_start or (dates[0] if dates else None),
        period_end=period_end or (dates[-1] if dates else None),
    )
    return entries, summary
