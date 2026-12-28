"""Dataset schema validator and exact account balance engine mirroring src/lib/analytics.ts."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from reconcile.loader import DataContext
from reconcile.models import StatementSummary

_YMD_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def r2(n: float) -> float:
    return round(float(n), 2)


@dataclass
class AccountBalanceRow:
    source_id: str
    name: str
    kind: str
    opening: float
    opening_date: str | None
    inflows: float
    outflows: float
    transfers_in: float
    transfers_out: float
    balance: float


def kind_of(t: dict[str, Any], ctx: DataContext) -> str:
    tp = ctx.types_by_id.get(t.get("typeId", ""))
    return tp["kind"] if tp else "expense"


def is_refund(t: dict[str, Any], ctx: DataContext) -> bool:
    if t.get("refund"):
        return True
    cat = ctx.categories_by_id.get(t.get("categoryId", ""))
    return bool(cat and cat.get("refund"))


def validate_transactions(ctx: DataContext, transactions_by_month: dict[str, list[dict[str, Any]]] | None = None) -> list[str]:
    """Validate all transactions across all months against config.json & merchants.json."""
    by_month = transactions_by_month if transactions_by_month is not None else ctx.transactions_by_month
    errors: list[str] = []
    seen_ids: dict[str, str] = {}

    types = ctx.types_by_id
    cats = ctx.categories_by_id
    subs = ctx.subcategories_by_id
    sources = ctx.sources_by_id
    merchants = ctx.merchants_by_id
    tags = ctx.tags_by_id
    locs = ctx.locations_by_id
    people = ctx.people_by_id
    reimb_subs = ctx.reimb_subs_by_id

    for month, rows in sorted(by_month.items()):
        for idx, t in enumerate(rows):
            tid = t.get("id")
            loc_label = f"{month}[{idx}]({tid or 'no-id'})"
            if not tid:
                errors.append(f"{loc_label}: missing id")
            elif tid in seen_ids:
                errors.append(f"{loc_label}: duplicate id already seen in {seen_ids[tid]}")
            else:
                seen_ids[tid] = month

            date = t.get("date", "")
            if not _YMD_RE.match(date):
                errors.append(f"{loc_label}: invalid date '{date}'")
            elif not date.startswith(month):
                errors.append(f"{loc_label}: date '{date}' outside month '{month}'")

            amt = t.get("amount")
            if not isinstance(amt, (int, float)) or amt <= 0:
                errors.append(f"{loc_label}: amount must be > 0 (got {amt!r})")

            type_id = t.get("typeId")
            if type_id not in types:
                errors.append(f"{loc_label}: unknown typeId '{type_id}'")

            cat_id = t.get("categoryId")
            cat = cats.get(cat_id)
            if not cat:
                errors.append(f"{loc_label}: unknown categoryId '{cat_id}'")
            elif type_id in types and cat.get("typeId") != type_id:
                errors.append(f"{loc_label}: categoryId '{cat_id}' belongs to type '{cat.get('typeId')}', not '{type_id}'")

            sub_id = t.get("subcategoryId")
            if sub_id:
                sub = subs.get(sub_id)
                if not sub:
                    errors.append(f"{loc_label}: unknown subcategoryId '{sub_id}'")
                elif sub.get("categoryId") != cat_id:
                    errors.append(f"{loc_label}: subcategoryId '{sub_id}' belongs to '{sub.get('categoryId')}', not '{cat_id}'")

            src_id = t.get("sourceId")
            if src_id not in sources:
                errors.append(f"{loc_label}: unknown sourceId '{src_id}'")

            to_src = t.get("toSourceId")
            if to_src and to_src not in sources:
                errors.append(f"{loc_label}: unknown toSourceId '{to_src}'")

            merch_id = t.get("merchantId")
            if merch_id and merch_id not in merchants:
                errors.append(f"{loc_label}: unknown merchantId '{merch_id}'")

            loc_id = t.get("locationId")
            if loc_id and loc_id not in locs:
                errors.append(f"{loc_label}: unknown locationId '{loc_id}'")

            person_id = t.get("personId")
            if person_id and person_id not in people:
                errors.append(f"{loc_label}: unknown personId '{person_id}'")

            for tg in t.get("tags") or []:
                if tg not in tags:
                    errors.append(f"{loc_label}: unknown tag '{tg}'")

            rsub = t.get("reimbursementSubcategoryId")
            if rsub and rsub not in reimb_subs:
                errors.append(f"{loc_label}: unknown reimbursementSubcategoryId '{rsub}'")

    return errors


def account_balances(ctx: DataContext, transactions: list[dict[str, Any]] | None = None) -> list[AccountBalanceRow]:
    """Mirror src/lib/analytics.ts#accountBalances() with identical rounding and opening-date rules."""
    txns = transactions if transactions is not None else ctx.all_transactions
    rows: dict[str, AccountBalanceRow] = {}
    for s in ctx.config.get("sources", []):
        if s.get("archived"):
            continue
        opening = float(s.get("openingBalance") or 0)
        rows[s["id"]] = AccountBalanceRow(
            source_id=s["id"],
            name=s["name"],
            kind=s["kind"],
            opening=opening,
            opening_date=s.get("openingBalanceDate"),
            inflows=0.0,
            outflows=0.0,
            transfers_in=0.0,
            transfers_out=0.0,
            balance=opening,
        )

    def apply(source_id: str, date: str, field: str, delta: float) -> None:
        acc = rows.get(source_id)
        if not acc:
            return
        if acc.opening_date and date < acc.opening_date:
            return
        setattr(acc, field, getattr(acc, field) + delta)

    for t in txns:
        k = kind_of(t, ctx)
        ref = is_refund(t, ctx)
        amt = float(t["amount"])
        date = t["date"]
        src = t["sourceId"]

        if k == "income":
            apply(src, date, "inflows", amt)
        elif k == "expense":
            apply(src, date, "inflows" if ref else "outflows", amt)
        elif k == "investment":
            apply(src, date, "outflows", amt)
        elif k == "transfer":
            if ref:
                apply(src, date, "inflows", amt)
            elif t.get("toSourceId"):
                apply(src, date, "transfers_out", amt)
                apply(t["toSourceId"], date, "transfers_in", amt)
            elif t.get("direction") == "in":
                apply(src, date, "transfers_in", amt)
            else:
                apply(src, date, "transfers_out", amt)

    out: list[AccountBalanceRow] = []
    for acc in rows.values():
        acc.inflows = r2(acc.inflows)
        acc.outflows = r2(acc.outflows)
        acc.transfers_in = r2(acc.transfers_in)
        acc.transfers_out = r2(acc.transfers_out)
        acc.balance = r2(acc.opening + acc.inflows + acc.transfers_in - acc.outflows - acc.transfers_out)
        out.append(acc)
    return out


def format_parity_report(
    balances: list[AccountBalanceRow],
    summaries: list[StatementSummary] | None = None,
) -> str:
    by_source: dict[str, StatementSummary] = {}
    for s in summaries or []:
        if s.closing_balance is not None:
            by_source[s.source_id] = s

    lines = [
        f"{'Source':<24} {'Kind':<12} {'Computed (₹)':>14} {'Statement (₹)':>14} {'Diff (₹)':>11}",
        "-" * 79,
    ]
    for acc in balances:
        st = by_source.get(acc.source_id)
        if st and st.closing_balance is not None:
            diff = r2(acc.balance - st.closing_balance)
            st_s = f"{st.closing_balance:,.2f}"
            diff_s = f"{diff:+,.2f}" if abs(diff) >= 0.005 else "0.00 OK"
        else:
            st_s = "—"
            diff_s = "—"
        lines.append(f"{acc.name:<24} {acc.kind:<12} {acc.balance:>14,.2f} {st_s:>14} {diff_s:>11}")
    return "\n".join(lines)
