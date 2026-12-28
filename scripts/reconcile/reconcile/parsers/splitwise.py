"""Parser for Splitwise v3 JSON exports (get_main_data + get_expenses)."""

from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from reconcile.models import RawEntry, StatementSummary

IST = timezone(timedelta(hours=5, minutes=30))


def _utc_to_ist_ymd(iso_str: str) -> str:
    s = (iso_str or "").replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(IST).strftime("%Y-%m-%d")
    except ValueError:
        return s[:10]


def is_splitwise_json(path: Path) -> bool:
    if path.suffix.lower() != ".json":
        return False
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return False
    if not isinstance(data, dict):
        return False
    if "main_data" in data and "expenses" in data:
        return True
    if "friends" in data and "user" in data and isinstance(data.get("friends"), list):
        return True
    if "expenses" in data and isinstance(data.get("expenses"), list):
        sample = data["expenses"][:1]
        if not sample or ("cost" in sample[0] and "users" in sample[0]):
            return True
    return False


def _find_rebalance_ids(expenses: list[dict[str, Any]], user_id: int) -> set[int]:
    """Identify zero-sum internal rebalance pairs (e.g. 'Settle all balances' across groups)."""
    skip: set[int] = set()
    by_day_amt: dict[tuple[str, float], list[tuple[int, float, str]]] = defaultdict(list)

    for exp in expenses:
        if exp.get("deleted_at") is not None:
            continue
        me = next((u for u in exp.get("users", []) if u.get("user_id") == user_id), None)
        if not me:
            continue
        net = round(float(me.get("net_balance") or 0), 2)
        if abs(net) < 0.005:
            continue
        day = _utc_to_ist_ymd(exp.get("date", ""))
        desc = (exp.get("description") or "").strip().lower()
        by_day_amt[(day, round(abs(net), 2))].append((int(exp["id"]), net, desc))

    for rows in by_day_amt.values():
        pos = [r for r in rows if r[1] > 0]
        neg = [r for r in rows if r[1] < 0]
        for pid, _, pdesc in pos:
            for nid, _, ndesc in neg:
                if pid in skip or nid in skip:
                    continue
                if "settle all balances" in pdesc or "settle all balances" in ndesc or (
                    ("settlement" in pdesc or "payment" == pdesc) and ("settlement" in ndesc or "payment" == ndesc)
                ):
                    skip.add(pid)
                    skip.add(nid)
    return skip


def parse_splitwise_files(
    paths: list[Path],
    source_id: str,
    target_month: str | None = None,
) -> tuple[list[RawEntry], StatementSummary | None]:
    main_data: dict[str, Any] | None = None
    expenses: list[dict[str, Any]] = []
    origin_names: list[str] = []

    for p in paths:
        origin_names.append(p.name)
        data = json.loads(p.read_text(encoding="utf-8"))
        if "main_data" in data and isinstance(data["main_data"], dict):
            main_data = data["main_data"]
        elif "friends" in data and "user" in data:
            main_data = data
        if "expenses" in data and isinstance(data["expenses"], list):
            expenses.extend(data["expenses"])

    user_id: int | None = None
    live_balance: float | None = None
    groups: dict[int, str] = {}
    friends_by_id: dict[int, str] = {}

    if main_data:
        user_id = main_data.get("user", {}).get("id")
        for g in main_data.get("groups", []):
            groups[int(g["id"])] = g.get("name", "")
        bal_sum = 0.0
        for fr in main_data.get("friends", []):
            name = " ".join(x for x in [fr.get("first_name"), fr.get("last_name")] if x).strip()
            friends_by_id[int(fr["id"])] = name
            for b in fr.get("balance", []):
                if (b.get("currency_code") or "INR") == "INR":
                    bal_sum += float(b.get("amount") or 0)
        live_balance = round(bal_sum, 2)

    if user_id is None:
        return [], None

    # Deduplicate expenses by Splitwise ID across multiple files
    unique_expenses = list({int(e["id"]): e for e in expenses if e.get("id") is not None}.values())
    rebalance_ids = _find_rebalance_ids(unique_expenses, user_id)

    entries: list[RawEntry] = []
    for exp in unique_expenses:
        eid = int(exp["id"])
        if exp.get("deleted_at") is not None or eid in rebalance_ids:
            continue
        date = _utc_to_ist_ymd(exp.get("date", ""))
        if target_month and not date.startswith(target_month):
            continue
        me = next((u for u in exp.get("users", []) if u.get("user_id") == user_id), None)
        if not me:
            continue
        paid = round(float(me.get("paid_share") or 0), 2)
        owed = round(float(me.get("owed_share") or 0), 2)
        net = round(float(me.get("net_balance") or 0), 2)
        if paid == 0 and owed == 0 and net == 0:
            continue

        desc = (exp.get("description") or "").strip()
        is_payment = bool(exp.get("payment"))
        group_name = groups.get(int(exp["group_id"])) if exp.get("group_id") else ""
        others = [
            friends_by_id.get(int(u["user_id"]), str(u["user_id"]))
            for u in exp.get("users", [])
            if u.get("user_id") != user_id
        ]

        # Friend paid for user (paid == 0, owed > 0) -> direct expense from splitwise source
        # User paid (paid > 0) or settlement -> carried in meta so engine pairs with bank/CC/wallet debit
        direction = "credit" if net > 0 else "debit"
        amount = owed if (not is_payment and paid == 0 and owed > 0) else round(abs(net), 2)
        if amount <= 0:
            continue

        payload = f"{source_id}|sw|{eid}"
        entries.append(
            RawEntry(
                entry_id=f"sw-{hashlib.sha1(payload.encode()).hexdigest()[:12]}",
                source_id=source_id,
                date=date,
                amount=amount,
                direction=direction,
                narration=desc or "Splitwise entry",
                origin_file=", ".join(origin_names),
                origin_parser="splitwise",
                ref_no=f"SW-{eid}",
                meta={
                    "splitwise_id": eid,
                    "is_payment": is_payment,
                    "paid_share": paid,
                    "owed_share": owed,
                    "net_balance": net,
                    "total_cost": round(float(exp.get("cost") or 0), 2),
                    "group": group_name,
                    "counterparties": others,
                },
            )
        )

    dates = sorted(e.date for e in entries)
    summary = StatementSummary(
        source_id=source_id,
        origin_file=", ".join(origin_names),
        origin_parser="splitwise",
        closing_balance=live_balance,
        row_count=len(entries),
        period_start=dates[0] if dates else None,
        period_end=dates[-1] if dates else None,
        notes=f"Live net balance from friends[].balance (skipped {len(rebalance_ids)} rebalance entries)",
    )
    return entries, summary
