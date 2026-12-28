"""Parsers for Gmail receipt bundles and portal order exports (Blinkit, Zepto, INDmoney, etc.)."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from reconcile.models import Receipt, ReceiptItem


def is_receipt_bundle_json(path: Path) -> bool:
    if path.suffix.lower() != ".json":
        return False
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return False
    if not isinstance(data, dict):
        return False
    return "receipts" in data or (data.get("source") in {"gmail", "blinkit", "zepto", "indmoney", "amazon", "zomato", "swiggy", "uber", "myntra", "nykaa"})


def _normalize_items(raw_items: list[dict[str, Any]]) -> list[ReceiptItem]:
    items: list[ReceiptItem] = []
    for it in raw_items or []:
        title = str(it.get("title") or it.get("name") or "").strip()
        if not title:
            continue
        amt = round(float(it.get("amount") or it.get("price") or 0), 2)
        qty = int(it.get("qty") or it.get("quantity") or 1)
        items.append(
            ReceiptItem(
                title=title,
                amount=amt,
                qty=qty,
                unit=it.get("unit"),
                returned=bool(it.get("returned")),
            )
        )
    return items


def parse_receipt_bundle(path: Path) -> list[Receipt]:
    data = json.loads(path.read_text(encoding="utf-8"))
    origin = str(data.get("source") or path.stem)
    raw_list = data.get("receipts") or data.get("orders") or []
    out: list[Receipt] = []

    for idx, row in enumerate(raw_list, start=1):
        vendor = str(row.get("vendor") or origin).strip().lower()
        date = str(row.get("date") or "")[:10]
        amt = round(abs(float(row.get("amount") or 0)), 2)
        if not date or amt <= 0:
            continue
        order_id = str(row.get("order_id") or row.get("orderId") or "").strip() or None
        rid = str(row.get("receipt_id") or "") or f"rcpt-{hashlib.sha1(f'{vendor}|{date}|{amt:.2f}|{order_id or idx}'.encode()).hexdigest()[:12]}"
        out.append(
            Receipt(
                receipt_id=rid,
                vendor=vendor,
                date=date,
                amount=amt,
                order_id=order_id,
                summary=row.get("summary") or row.get("description"),
                driver_name=row.get("driver_name") or row.get("driver"),
                location_hint=row.get("location_hint") or row.get("city"),
                payment_hint=row.get("payment_hint") or row.get("payment_method"),
                is_refund=bool(row.get("is_refund")),
                items=_normalize_items(row.get("items", [])),
                raw_snippet=row.get("raw_snippet"),
                origin=origin,
            )
        )
    return out
