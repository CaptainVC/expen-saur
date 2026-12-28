"""Parser for HDFC Bank Savings/Current statements (.xls BIFF8, .xlsx, .csv)."""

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


def _parse_signed_amount(raw: object) -> float | None:
    if raw is None or raw == "":
        return None
    if isinstance(raw, (int, float)):
        return round(float(raw), 2)
    cleaned = _AMOUNT_RE.sub("", str(raw)).strip()
    if not cleaned:
        return None
    try:
        return round(float(cleaned), 2)
    except ValueError:
        return None


def _parse_date(raw: object) -> str | None:
    if raw is None:
        return None
    if isinstance(raw, datetime):
        return raw.strftime("%Y-%m-%d")
    s = str(raw).strip()
    for fmt in ("%d/%m/%y", "%d/%m/%Y", "%d-%m-%Y", "%d-%m-%y", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def _read_rows(path: Path) -> list[list[object]]:
    ext = path.suffix.lower()
    if ext == ".xls":
        wb = xlrd.open_workbook(str(path))
        sh = wb.sheet_by_index(0)
        return [[sh.cell_value(r, c) for c in range(sh.ncols)] for r in range(sh.nrows)]
    if ext == ".xlsx":
        wb = openpyxl.load_workbook(str(path), data_only=True, read_only=True)
        sh = wb.active
        return [list(r) for r in sh.iter_rows(values_only=True)]
    if ext == ".csv":
        with path.open("r", encoding="utf-8", errors="replace") as f:
            return [row for row in csv.reader(f)]
    return []


def is_hdfc_bank(path: Path) -> bool:
    if path.suffix.lower() not in {".xls", ".xlsx", ".csv"}:
        return False
    try:
        rows = _read_rows(path)[:30]
    except Exception:
        return False
    flat = " ".join(str(c or "") for r in rows for c in r).lower()
    return "hdfc bank" in flat and "withdrawal amt" in flat and "narration" in flat


def parse_hdfc_bank(path: Path, source_id: str) -> tuple[list[RawEntry], StatementSummary]:
    rows = _read_rows(path)
    header_idx: int | None = None
    col_map = {"date": 0, "narration": 1, "ref": 2, "withdrawal": 4, "deposit": 5, "balance": 6}

    for i, row in enumerate(rows):
        lowered = [str(c or "").strip().lower() for c in row]
        if "narration" in lowered and any("withdrawal" in c for c in lowered):
            header_idx = i
            for ci, name in enumerate(lowered):
                if name == "date":
                    col_map["date"] = ci
                elif "narration" in name:
                    col_map["narration"] = ci
                elif "ref" in name or "chq" in name:
                    col_map["ref"] = ci
                elif "withdrawal" in name or "debit" in name:
                    col_map["withdrawal"] = ci
                elif "deposit" in name or "credit" in name:
                    col_map["deposit"] = ci
                elif "balance" in name:
                    col_map["balance"] = ci
            break

    entries: list[RawEntry] = []
    opening_bal: float | None = None
    closing_bal: float | None = None

    if header_idx is not None:
        for idx, row in enumerate(rows[header_idx + 1 :], start=1):
            if not row or len(row) <= max(col_map.values()):
                continue
            first = str(row[col_map["date"]] or "").strip()
            if first.startswith("****") or "statement summary" in first.lower():
                if entries:
                    break
                continue
            date = _parse_date(row[col_map["date"]])
            if not date:
                continue
            narration = re.sub(r"\s+", " ", str(row[col_map["narration"]] or "")).strip()
            if not narration:
                continue
            w = _parse_amount(row[col_map["withdrawal"]])
            d = _parse_amount(row[col_map["deposit"]])
            bal = _parse_signed_amount(row[col_map["balance"]])
            ref = str(row[col_map["ref"]] or "").strip() or None

            if w is not None:
                direction, amt = "debit", w
            elif d is not None:
                direction, amt = "credit", d
            else:
                continue

            if bal is not None:
                closing_bal = bal
                if opening_bal is None:
                    opening_bal = round(bal + amt if direction == "debit" else bal - amt, 2)

            payload = f"{source_id}|{date}|{direction}|{amt:.2f}|{narration.upper()}|{ref or idx}"
            entries.append(
                RawEntry(
                    entry_id=f"hdfc-{hashlib.sha1(payload.encode()).hexdigest()[:12]}",
                    source_id=source_id,
                    date=date,
                    amount=amt,
                    direction=direction,
                    narration=narration,
                    origin_file=path.name,
                    origin_parser="hdfc_bank",
                    running_balance=bal,
                    ref_no=ref,
                )
            )

    dates = sorted(e.date for e in entries)
    summary = StatementSummary(
        source_id=source_id,
        origin_file=path.name,
        origin_parser="hdfc_bank",
        opening_balance=opening_bal,
        closing_balance=closing_bal,
        total_debits=round(sum(e.amount for e in entries if e.direction == "debit"), 2),
        total_credits=round(sum(e.amount for e in entries if e.direction == "credit"), 2),
        row_count=len(entries),
        period_start=dates[0] if dates else None,
        period_end=dates[-1] if dates else None,
    )
    return entries, summary
