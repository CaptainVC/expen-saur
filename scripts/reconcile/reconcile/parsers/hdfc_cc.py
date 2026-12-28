"""Parser for HDFC Credit Card statements (~|~ delimited CSV, standard CSV)."""

from __future__ import annotations

import csv
import hashlib
import re
from datetime import datetime
from pathlib import Path

from reconcile.models import RawEntry, StatementSummary

_AMOUNT_RE = re.compile(r"[^\d.\-]")


def _parse_amount(raw: str) -> float | None:
    cleaned = _AMOUNT_RE.sub("", raw or "").strip()
    if not cleaned:
        return None
    try:
        return round(abs(float(cleaned)), 2)
    except ValueError:
        return None


def _parse_date(raw: str) -> str | None:
    s = (raw or "").strip()
    for fmt in ("%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M", "%d/%m/%Y", "%d-%m-%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def _make_entry_id(source_id: str, date: str, direction: str, amount: float, narration: str, idx: int) -> str:
    payload = f"{source_id}|{date}|{direction}|{amount:.2f}|{narration.strip().upper()}|{idx}"
    return f"cc-{hashlib.sha1(payload.encode()).hexdigest()[:12]}"


def is_hdfc_cc_csv(path: Path) -> bool:
    if path.suffix.lower() not in {".csv", ".txt"}:
        return False
    try:
        head = path.read_text(encoding="utf-8", errors="replace")[:4000]
    except OSError:
        return False
    return "~|~" in head and ("Transaction type" in head or "Card No:" in head or "Debit /Credit" in head)


def parse_hdfc_cc_csv(path: Path, source_id: str) -> tuple[list[RawEntry], StatementSummary]:
    text = path.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines()
    delim = "~|~" if "~|~" in text[:4000] else ","

    opening_bal: float | None = None
    total_credits: float | None = None
    total_debits: float | None = None
    total_dues: float | None = None

    def split_row(line: str) -> list[str]:
        if delim == "~|~":
            return [c.strip() for c in line.split("~|~")]
        return [c.strip() for c in next(csv.reader([line]))]

    header_idx: int | None = None
    date_col = 2
    desc_col = 3
    amt_col = 4
    dc_col = 5

    for i, line in enumerate(lines):
        cols = split_row(line)
        lowered = [c.lower() for c in cols]
        if any("opening bal" in c for c in lowered) and i + 1 < len(lines):
            nxt = split_row(lines[i + 1])
            # Format: Opening Bal ~|~ - ~|~ Payment / Credit ~|~ + ~|~ Purchases / Debits ~|~ + ~|~ Finance ~|~ = ~|~ Total Dues
            if len(nxt) >= 9:
                opening_bal = _parse_amount(nxt[0])
                total_credits = _parse_amount(nxt[2])
                total_debits = _parse_amount(nxt[4])
                total_dues = _parse_amount(nxt[8])
        if any(c == "date" for c in lowered) and any("description" in c for c in lowered):
            header_idx = i
            for ci, cname in enumerate(lowered):
                if cname == "date":
                    date_col = ci
                elif "description" in cname:
                    desc_col = ci
                elif cname in {"amt", "amount"}:
                    amt_col = ci
                elif "debit" in cname or "cr" in cname:
                    dc_col = ci
            break

    entries: list[RawEntry] = []
    if header_idx is not None:
        for row_idx, line in enumerate(lines[header_idx + 1 :], start=1):
            if not line.strip():
                continue
            cols = split_row(line)
            if len(cols) <= max(date_col, desc_col, amt_col):
                continue
            # Stop when NeuCoins / Rewards summary section starts
            if any("neucoins" in c.lower() or "opening neucoins" in c.lower() or "programs" == c.lower() for c in cols[:2]):
                break
            date = _parse_date(cols[date_col])
            amt = _parse_amount(cols[amt_col])
            narration = re.sub(r"\s+", " ", cols[desc_col]).strip()
            if not date or amt is None or amt <= 0 or not narration:
                continue
            dc_flag = cols[dc_col].strip().lower() if dc_col < len(cols) else ""
            direction = "credit" if dc_flag in {"cr", "credit", "c"} else "debit"
            entries.append(
                RawEntry(
                    entry_id=_make_entry_id(source_id, date, direction, amt, narration, row_idx),
                    source_id=source_id,
                    date=date,
                    amount=amt,
                    direction=direction,
                    narration=narration,
                    origin_file=path.name,
                    origin_parser="hdfc_cc_csv",
                    meta={"txn_type": cols[0] if cols else ""},
                )
            )

    dates = sorted(e.date for e in entries)
    # In Expen-saur, credit card balances are negative when money is owed
    closing_bal = -total_dues if total_dues is not None else None
    summary = StatementSummary(
        source_id=source_id,
        origin_file=path.name,
        origin_parser="hdfc_cc_csv",
        opening_balance=-opening_bal if opening_bal is not None else None,
        closing_balance=closing_bal,
        total_debits=total_debits if total_debits is not None else round(sum(e.amount for e in entries if e.direction == "debit"), 2),
        total_credits=total_credits if total_credits is not None else round(sum(e.amount for e in entries if e.direction == "credit"), 2),
        row_count=len(entries),
        period_start=dates[0] if dates else None,
        period_end=dates[-1] if dates else None,
    )
    return entries, summary
