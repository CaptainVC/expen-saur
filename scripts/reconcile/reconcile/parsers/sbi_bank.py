"""Parser for State Bank of India (SBI) statements (.xlsx, .xls, .csv)."""

from __future__ import annotations

import csv
import hashlib
import re
from datetime import datetime
from pathlib import Path

import openpyxl
import xlrd

from reconcile.models import RawEntry, StatementSummary

_AMOUNT_RE = re.compile(r"[^\d.\-]")


def _parse_amount(raw: object) -> float | None:
    if raw is None or raw == "":
        return None
    if isinstance(raw, (int, float)):
        v = round(abs(float(raw)), 2)
        return v if v > 0 else None
    cleaned = _AMOUNT_RE.sub("", str(raw)).strip()
    if not cleaned:
        return None
    try:
        v = round(abs(float(cleaned)), 2)
        return v if v > 0 else None
    except ValueError:
        return None


def _parse_balance(raw: object) -> float | None:
    if raw is None or raw == "":
        return None
    if isinstance(raw, (int, float)):
        return round(float(raw), 2)
    s = str(raw).strip().upper()
    is_dr = s.endswith("DR")
    cleaned = _AMOUNT_RE.sub("", s).strip()
    if not cleaned:
        return None
    try:
        val = round(float(cleaned), 2)
        return -abs(val) if is_dr else val
    except ValueError:
        return None


def _parse_date(raw: object) -> str | None:
    if raw is None:
        return None
    if isinstance(raw, datetime):
        return raw.strftime("%Y-%m-%d")
    s = str(raw).strip()
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%d %b %Y", "%d/%m/%y", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def _read_rows(path: Path) -> list[list[object]]:
    ext = path.suffix.lower()
    if ext == ".xlsx":
        wb = openpyxl.load_workbook(str(path), data_only=True, read_only=True)
        sh = wb.active
        return [list(r) for r in sh.iter_rows(values_only=True)]
    if ext == ".xls":
        wb = xlrd.open_workbook(str(path))
        sh = wb.sheet_by_index(0)
        return [[sh.cell_value(r, c) for c in range(sh.ncols)] for r in range(sh.nrows)]
    if ext == ".csv":
        with path.open("r", encoding="utf-8", errors="replace") as f:
            return [row for row in csv.reader(f)]
    return []


def is_sbi_bank(path: Path) -> bool:
    if path.suffix.lower() not in {".xlsx", ".xls", ".csv"}:
        return False
    try:
        rows = _read_rows(path)[:25]
    except Exception:
        return False
    flat = " ".join(str(c or "") for r in rows for c in r).lower()
    return ("state bank of india" in flat or "sbi" in flat) and "debit" in flat and "credit" in flat and ("details" in flat or "description" in flat)


def parse_sbi_bank(path: Path, source_id: str) -> tuple[list[RawEntry], StatementSummary]:
    rows = _read_rows(path)
    header_idx: int | None = None
    col_map = {"date": 0, "details": 1, "ref": 2, "debit": 3, "credit": 4, "balance": 5}

    for i, row in enumerate(rows):
        lowered = [str(c or "").strip().lower() for c in row]
        if any(c in {"date", "txn date"} for c in lowered) and any(c in {"details", "description"} for c in lowered) and "debit" in lowered:
            header_idx = i
            for ci, name in enumerate(lowered):
                if name in {"date", "txn date"}:
                    col_map["date"] = ci
                elif name in {"details", "description"}:
                    col_map["details"] = ci
                elif "ref" in name or "cheque" in name:
                    col_map["ref"] = ci
                elif name == "debit":
                    col_map["debit"] = ci
                elif name == "credit":
                    col_map["credit"] = ci
                elif "balance" in name:
                    col_map["balance"] = ci
            break

    entries: list[RawEntry] = []
    opening_bal: float | None = None
    closing_bal: float | None = None
    summary_debits: float | None = None
    summary_credits: float | None = None

    if header_idx is not None:
        for idx, row in enumerate(rows[header_idx + 1 :], start=1):
            if not row:
                continue
            first = str(row[0] or "").strip().lower()
            if "statement summary" in first:
                # Look ahead for Brought Forward / Closing Balance row
                for sr in rows[header_idx + idx + 1 : header_idx + idx + 5]:
                    s_low = [str(c or "").strip().lower() for c in sr]
                    if any("brought forward" in c for c in s_low):
                        continue
                    if len(sr) >= 6 and _parse_balance(sr[0]) is not None:
                        opening_bal = _parse_balance(sr[0])
                        summary_debits = _parse_amount(sr[3])
                        summary_credits = _parse_amount(sr[4])
                        closing_bal = _parse_balance(sr[5])
                        break
                break
            if len(row) <= max(col_map.values()):
                continue
            date = _parse_date(row[col_map["date"]])
            if not date:
                continue
            narration = re.sub(r"\s+", " ", str(row[col_map["details"]] or "")).strip()
            if not narration:
                continue
            dr = _parse_amount(row[col_map["debit"]])
            cr = _parse_amount(row[col_map["credit"]])
            bal = _parse_balance(row[col_map["balance"]])
            ref = str(row[col_map["ref"]] or "").strip() or None

            if dr is not None:
                direction, amt = "debit", dr
            elif cr is not None:
                direction, amt = "credit", cr
            else:
                continue

            if bal is not None:
                closing_bal = bal
                if opening_bal is None:
                    opening_bal = round(bal + amt if direction == "debit" else bal - amt, 2)

            payload = f"{source_id}|{date}|{direction}|{amt:.2f}|{narration.upper()}|{ref or idx}"
            entries.append(
                RawEntry(
                    entry_id=f"sbi-{hashlib.sha1(payload.encode()).hexdigest()[:12]}",
                    source_id=source_id,
                    date=date,
                    amount=amt,
                    direction=direction,
                    narration=narration,
                    origin_file=path.name,
                    origin_parser="sbi_bank",
                    running_balance=bal,
                    ref_no=ref,
                )
            )

    dates = sorted(e.date for e in entries)
    summary = StatementSummary(
        source_id=source_id,
        origin_file=path.name,
        origin_parser="sbi_bank",
        opening_balance=opening_bal,
        closing_balance=closing_bal,
        total_debits=summary_debits if summary_debits is not None else round(sum(e.amount for e in entries if e.direction == "debit"), 2),
        total_credits=summary_credits if summary_credits is not None else round(sum(e.amount for e in entries if e.direction == "credit"), 2),
        row_count=len(entries),
        period_start=dates[0] if dates else None,
        period_end=dates[-1] if dates else None,
    )
    return entries, summary
