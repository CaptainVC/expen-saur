"""Stages 2 & 3: Transfer pairing, deduplication, receipt matching, and deterministic rules engine."""

from __future__ import annotations

import re
import uuid
from collections import Counter, defaultdict
from datetime import date as dt_date, datetime, timezone
from itertools import combinations
from pathlib import Path
from typing import Any

from reconcile.loader import DataContext, write_json
from reconcile.models import RawEntry, Receipt, StagedIssue, StagingBundle, StatementSummary
from reconcile.parsers import DropFolderResult, resolve_source_ids
from reconcile.validator import is_refund, kind_of

_NS = uuid.UUID("6e3f0f80-9a77-4f86-94c6-2c08f4162c91")

MULTI_ITEM_MERCHANTS = {
    "blinkit",
    "zepto",
    "amazon",
    "amazon-now",
    "flipkart",
    "flipkart-minutes",
    "myntra",
    "nykaa",
    "nykaa-fashion",
    "the-souled-store",
}

SINGLE_ORDER_PORTALS = {"zomato", "swiggy", "uber", "district", "district-dining", "bisleri", "indmoney", "powerlook"}

_TRANSFER_HINT_RE = re.compile(
    r"\b(imps|neft|rtgs|billpay|credit card payment|added money|wallet topup|top.?up|transfer|mobikwik|sbi|hdfc)\b",
    re.I,
)
_CASHBACK_RE = re.compile(r"\b(cashback|supercash|reward|cash back)\b", re.I)
_STOPWORDS = {"paid", "to", "from", "upi", "dr", "cr", "wdl", "tfr", "dep", "pvt", "ltd", "private", "limited", "india", "technologies", "payments", "bank", "ref", "via"}


def _ymd_to_date(s: str) -> dt_date:
    return dt_date.fromisoformat(s[:10])


def _days_between(a: str, b: str) -> int:
    return abs((_ymd_to_date(a) - _ymd_to_date(b)).days)


def _det_id(seed: str) -> str:
    return str(uuid.uuid5(_NS, seed))


def _norm_tokens(text: str) -> set[str]:
    cleaned = re.sub(r"[^a-z0-9]+", " ", (text or "").lower())
    return {tok for tok in cleaned.split() if len(tok) >= 3 and tok not in _STOPWORDS and not tok.isdigit()}


def _pick_default_ids(ctx: DataContext, direction: str) -> tuple[str, str, str | None]:
    """Choose valid fallback (typeId, categoryId, subcategoryId) from config.json."""
    if direction == "credit":
        inc_type = next((t["id"] for t in ctx.config.get("types", []) if t.get("kind") == "income" and not t.get("archived")), "income")
        inc_cat = next(
            (c["id"] for c in ctx.config.get("categories", []) if c.get("typeId") == inc_type and not c.get("archived") and "other" in c["id"]),
            next((c["id"] for c in ctx.config.get("categories", []) if c.get("typeId") == inc_type and not c.get("archived")), "income-other"),
        )
        inc_sub = next((s["id"] for s in ctx.config.get("subcategories", []) if s.get("categoryId") == inc_cat and not s.get("archived")), None)
        return inc_type, inc_cat, inc_sub

    exp_type = next((t["id"] for t in ctx.config.get("types", []) if t.get("kind") == "expense" and not t.get("archived")), "expense")
    exp_cat = next(
        (c["id"] for c in ctx.config.get("categories", []) if c.get("typeId") == exp_type and not c.get("archived") and "other" in c["id"]),
        next((c["id"] for c in ctx.config.get("categories", []) if c.get("typeId") == exp_type and not c.get("archived")), "other"),
    )
    exp_sub = next(
        (s["id"] for s in ctx.config.get("subcategories", []) if s.get("categoryId") == exp_cat and not s.get("archived") and ("other" in s["id"] or "misc" in s["id"])),
        next((s["id"] for s in ctx.config.get("subcategories", []) if s.get("categoryId") == exp_cat and not s.get("archived")), None),
    )
    return exp_type, exp_cat, exp_sub


def _pair_transfers(entries: list[RawEntry], ctx: DataContext) -> tuple[list[dict[str, Any]], list[RawEntry]]:
    """Pair opposite-direction equal-amount rows across distinct non-Splitwise accounts."""
    debits = [e for e in entries if e.direction == "debit" and e.origin_parser != "splitwise"]
    credits = [e for e in entries if e.direction == "credit" and e.origin_parser != "splitwise"]
    used: set[str] = set()
    paired_txns: list[dict[str, Any]] = []
    now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    transfer_type = next((t["id"] for t in ctx.config.get("types", []) if t.get("kind") == "transfer" and not t.get("archived")), "transfer")
    inter_cat = "inter-account" if "inter-account" in ctx.categories_by_id else next(
        (c["id"] for c in ctx.config.get("categories", []) if c.get("typeId") == transfer_type and not c.get("refund")),
        "inter-account",
    )
    app_wallet_cat = "app-wallet" if "app-wallet" in ctx.categories_by_id else inter_cat

    for dr in sorted(debits, key=lambda x: (x.date, -x.amount)):
        if dr.entry_id in used:
            continue
        best: RawEntry | None = None
        best_days = 99
        for cr in credits:
            if cr.entry_id in used or cr.source_id == dr.source_id:
                continue
            if abs(dr.amount - cr.amount) > 0.01:
                continue
            days = _days_between(dr.date, cr.date)
            if days > 2:
                continue
            if not (_TRANSFER_HINT_RE.search(dr.narration) or _TRANSFER_HINT_RE.search(cr.narration)):
                continue
            if days < best_days:
                best = cr
                best_days = days
        if best is None:
            continue
        used.add(dr.entry_id)
        used.add(best.entry_id)

        src_kind = ctx.sources_by_id.get(dr.source_id, {}).get("kind")
        dst_kind = ctx.sources_by_id.get(best.source_id, {}).get("kind")
        cat_id = app_wallet_cat if ("app_wallet" in {src_kind, dst_kind}) else inter_cat
        src_name = ctx.sources_by_id.get(dr.source_id, {}).get("name", dr.source_id)
        dst_name = ctx.sources_by_id.get(best.source_id, {}).get("name", best.source_id)

        txn: dict[str, Any] = {
            "id": _det_id(f"transfer:{dr.entry_id}:{best.entry_id}"),
            "date": dr.date,
            "amount": round(dr.amount, 2),
            "typeId": transfer_type,
            "categoryId": cat_id,
            "sourceId": dr.source_id,
            "toSourceId": best.source_id,
            "description": f"{src_name} → {dst_name}",
            "notes": f"Paired transfer · {dr.narration[:60]} ↔ {best.narration[:60]}",
            "createdAt": now,
            "updatedAt": now,
        }
        if "online" in ctx.tags_by_id:
            txn["tags"] = ["online"]
        paired_txns.append(txn)

    remaining = [e for e in entries if e.entry_id not in used]
    return paired_txns, remaining


def _existing_flows(existing_txns: list[dict[str, Any]], ctx: DataContext) -> list[dict[str, Any]]:
    """Expand existing month transactions into source-level debit/credit flows for exact deduplication."""
    flows: list[dict[str, Any]] = []
    for t in existing_txns:
        k = kind_of(t, ctx)
        ref = is_refund(t, ctx)
        amt = round(float(t["amount"]), 2)
        date = t["date"]
        src = t["sourceId"]
        if k == "income" or (k == "expense" and ref) or (k == "transfer" and ref):
            flows.append({"id": t["id"], "sourceId": src, "date": date, "amount": amt, "direction": "credit", "txn": t})
        elif k in {"expense", "investment"}:
            flows.append({"id": t["id"], "sourceId": src, "date": date, "amount": amt, "direction": "debit", "txn": t})
        elif k == "transfer":
            if t.get("toSourceId"):
                flows.append({"id": t["id"], "sourceId": src, "date": date, "amount": amt, "direction": "debit", "txn": t})
                flows.append({"id": t["id"], "sourceId": t["toSourceId"], "date": date, "amount": amt, "direction": "credit", "txn": t})
            elif t.get("direction") == "in":
                flows.append({"id": t["id"], "sourceId": src, "date": date, "amount": amt, "direction": "credit", "txn": t})
            else:
                flows.append({"id": t["id"], "sourceId": src, "date": date, "amount": amt, "direction": "debit", "txn": t})
    return flows


def _find_subset_sum(
    indices: list[int],
    flows: list[dict[str, Any]],
    target: float,
    max_size: int = 6,
) -> list[int] | None:
    """Find a small subset (size 2..max_size) of flow indices whose amounts sum to target ± 0.02."""
    # Cap candidate pool to avoid combinatorial blowup on unusually busy days
    cands = [i for i in indices if flows[i]["amount"] <= target + 0.02][:18]
    if len(cands) < 2:
        return None
    for size in range(2, min(max_size, len(cands)) + 1):
        for comb in combinations(cands, size):
            if abs(sum(flows[i]["amount"] for i in comb) - target) <= 0.02:
                return list(comb)
    return None


def _dedupe_against_existing(
    entries: list[RawEntry],
    existing_txns: list[dict[str, Any]],
    ctx: DataContext,
) -> tuple[list[RawEntry], int, list[dict[str, Any]]]:
    """Multi-pass deduplicator:
    Pass 1: Exact single-row matches (source, direction, amount ± 0.01, date ± 1d).
    Pass 2: Aggregated wallet cashback match / true-up (many small cashback credits -> 1 monthly row).
    Pass 3: Subset-sum matches for split orders (Blinkit/Amazon/Splitwise 2..6 rows summing to statement amount).
    Pass 4: Rounded mobile-entry true-ups (same day + overlapping tokens, diff <= ₹1).
    """
    flows = _existing_flows(existing_txns, ctx)
    used_flow_idx: set[int] = set()
    matched_entry_ids: set[str] = set()
    already_present = 0
    true_ups: list[dict[str, Any]] = []

    # Pass 1: Exact single-row matches first (prevents another same-day row from stealing a split)
    for e in entries:
        exact_idx: int | None = None
        best_day_diff = 99
        for idx, fl in enumerate(flows):
            if idx in used_flow_idx:
                continue
            if fl["sourceId"] != e.source_id or fl["direction"] != e.direction:
                continue
            if abs(fl["amount"] - e.amount) > 0.01:
                continue
            dd = _days_between(fl["date"], e.date)
            if dd <= 1 and dd < best_day_diff:
                exact_idx = idx
                best_day_diff = dd
        if exact_idx is not None:
            used_flow_idx.add(exact_idx)
            matched_entry_ids.add(e.entry_id)
            already_present += 1

    # Pass 2: Aggregated wallet cashback credits (e.g. 20+ tiny MobiKwik cashbacks -> 1 monthly cashback row)
    cb_by_source: dict[str, list[RawEntry]] = defaultdict(list)
    for e in entries:
        if e.entry_id in matched_entry_ids:
            continue
        if e.direction == "credit" and _CASHBACK_RE.search(e.narration):
            cb_by_source[e.source_id].append(e)

    for src_id, cb_entries in cb_by_source.items():
        if len(cb_entries) < 2:
            continue
        cb_total = round(sum(x.amount for x in cb_entries), 2)
        existing_cb_idxs = [
            idx
            for idx, fl in enumerate(flows)
            if idx not in used_flow_idx
            and fl["sourceId"] == src_id
            and fl["direction"] == "credit"
            and (
                fl["txn"].get("subcategoryId") == "cashback-rewards"
                or _CASHBACK_RE.search(fl["txn"].get("description") or "")
            )
        ]
        if not existing_cb_idxs:
            continue
        existing_cb_sum = round(sum(flows[i]["amount"] for i in existing_cb_idxs), 2)
        if abs(existing_cb_sum - cb_total) <= 0.02:
            used_flow_idx.update(existing_cb_idxs)
            for x in cb_entries:
                matched_entry_ids.add(x.entry_id)
                already_present += 1
        elif len(existing_cb_idxs) == 1 and cb_total > existing_cb_sum:
            # Incremental month close: update existing monthly cashback aggregate upward
            idx0 = existing_cb_idxs[0]
            used_flow_idx.add(idx0)
            latest = max(x.date for x in cb_entries)
            true_ups.append(
                {
                    "existing_id": flows[idx0]["id"],
                    "date": latest,
                    "source_id": src_id,
                    "old_amount": existing_cb_sum,
                    "new_amount": cb_total,
                    "narration": f"Consolidated {len(cb_entries)} wallet cashbacks",
                }
            )
            for x in cb_entries:
                matched_entry_ids.add(x.entry_id)
                already_present += 1

    # Pass 3: Subset-sum matches (split Blinkit/Amazon orders OR Splitwise personal + transfer splits)
    for e in entries:
        if e.entry_id in matched_entry_ids:
            continue
        avail_same_day = [
            idx
            for idx, fl in enumerate(flows)
            if idx not in used_flow_idx
            and fl["sourceId"] == e.source_id
            and fl["direction"] == e.direction
            and _days_between(fl["date"], e.date) <= 1
        ]
        # Prefer subsets sharing a merchantId first, then any same-day subset (e.g. Splitwise expense + transfer)
        by_merchant: dict[str, list[int]] = defaultdict(list)
        for idx in avail_same_day:
            mid = flows[idx]["txn"].get("merchantId") or ""
            if mid:
                by_merchant[mid].append(idx)
        subset: list[int] | None = None
        for m_idxs in by_merchant.values():
            subset = _find_subset_sum(m_idxs, flows, e.amount)
            if subset:
                break
        if subset is None:
            subset = _find_subset_sum(avail_same_day, flows, e.amount)
        if subset is not None:
            used_flow_idx.update(subset)
            matched_entry_ids.add(e.entry_id)
            already_present += 1

    # Pass 4: Rounded mobile-entry true-ups (same source, exact date, overlapping tokens, diff <= ₹1)
    kept: list[RawEntry] = []
    for e in entries:
        if e.entry_id in matched_entry_ids:
            continue
        e_tokens = _norm_tokens(e.narration)
        trueup_idx: int | None = None
        for idx, fl in enumerate(flows):
            if idx in used_flow_idx:
                continue
            if fl["sourceId"] != e.source_id or fl["direction"] != e.direction or fl["date"] != e.date:
                continue
            diff = abs(fl["amount"] - e.amount)
            if 0.01 < diff <= 1.0:
                t = fl["txn"]
                merch = ctx.merchants_by_id.get(t.get("merchantId") or "", {})
                t_tokens = _norm_tokens(
                    " ".join(
                        [
                            t.get("description") or "",
                            t.get("payee") or "",
                            merch.get("name") or "",
                            " ".join(merch.get("aliases") or []),
                        ]
                    )
                )
                if e_tokens & t_tokens:
                    trueup_idx = idx
                    break
        if trueup_idx is not None:
            used_flow_idx.add(trueup_idx)
            fl = flows[trueup_idx]
            true_ups.append(
                {
                    "existing_id": fl["id"],
                    "date": e.date,
                    "source_id": e.source_id,
                    "old_amount": fl["amount"],
                    "new_amount": e.amount,
                    "narration": e.narration,
                }
            )
            already_present += 1
            continue
        kept.append(e)

    return kept, already_present, true_ups


def _match_merchant(narration: str, ctx: DataContext) -> dict[str, Any] | None:
    """Match narration against data/merchants.json names and aliases (longest safe match wins)."""
    norm = re.sub(r"[^a-z0-9]+", " ", narration.lower()).strip()
    if not norm:
        return None
    best_merchant: dict[str, Any] | None = None
    best_len = 0

    for m in ctx.merchants:
        if m.get("archived"):
            continue
        candidates = [m.get("name", ""), *(m.get("aliases") or [])]
        for raw_alias in candidates:
            alias = re.sub(r"[^a-z0-9]+", " ", str(raw_alias).lower()).strip()
            if len(alias) < 3:
                continue
            # Require word boundaries for short aliases; allow substring for longer distinctive names
            if len(alias) <= 5:
                matched = bool(re.search(rf"\b{re.escape(alias)}\b", norm))
            else:
                matched = alias in norm
            if matched and len(alias) > best_len:
                best_merchant = m
                best_len = len(alias)
    return best_merchant


def _match_narration_rule(entry: RawEntry, ctx: DataContext) -> dict[str, Any] | None:
    for rule in ctx.rules.get("narrationRules", []):
        if rule.get("sourceId") and rule["sourceId"] != entry.source_id:
            continue
        if rule.get("direction") and rule["direction"] != entry.direction:
            continue
        pattern = rule.get("pattern")
        if not pattern:
            continue
        try:
            if re.search(pattern, entry.narration, re.I):
                return rule
        except re.error:
            if pattern.lower() in entry.narration.lower():
                return rule
    return None


def _match_receipts(entry: RawEntry, receipts: list[Receipt]) -> list[Receipt]:
    matches: list[Receipt] = []
    nar_low = entry.narration.lower()
    want_refund = entry.direction == "credit"
    for r in receipts:
        if r.is_refund != want_refund:
            continue
        if _days_between(entry.date, r.date) > 2:
            continue
        amt_diff = abs(entry.amount - r.amount)
        if amt_diff <= 1.0:
            matches.append(r)
        elif r.vendor == "uber" and r.driver_name and amt_diff <= 10.0:
            first_tok = r.driver_name.strip().split()[0].lower()
            if len(first_tok) >= 3 and first_tok in nar_low:
                matches.append(r)
    return matches


def _similar_history(entry: RawEntry, merchant_id: str | None, ctx: DataContext, target_month: str) -> list[dict[str, Any]]:
    e_tokens = _norm_tokens(entry.narration)
    scored: list[tuple[int, str, dict[str, Any]]] = []
    for m, rows in ctx.transactions_by_month.items():
        if m == target_month:
            continue
        for t in rows:
            score = 0
            if merchant_id and t.get("merchantId") == merchant_id:
                score += 5
            t_tokens = _norm_tokens(f"{t.get('description', '')} {t.get('payee', '')} {t.get('notes', '')}")
            overlap = len(e_tokens & t_tokens)
            score += overlap * 2
            if score >= 4:
                scored.append((score, t.get("date", ""), t))
    scored.sort(key=lambda x: (-x[0], x[1]), reverse=False)
    scored.sort(key=lambda x: (-x[0], -int(x[1].replace("-", "") or 0)))
    out: list[dict[str, Any]] = []
    for _, _, t in scored[:3]:
        out.append(
            {
                "date": t.get("date"),
                "amount": t.get("amount"),
                "typeId": t.get("typeId"),
                "categoryId": t.get("categoryId"),
                "subcategoryId": t.get("subcategoryId"),
                "merchantId": t.get("merchantId"),
                "description": t.get("description"),
                "tags": t.get("tags"),
            }
        )
    return out


def build_staging_bundle(
    month: str,
    ctx: DataContext,
    drop: DropFolderResult,
    drop_dir: Path | None = None,
) -> StagingBundle:
    """Run Stages 2 & 3 deterministically and produce a StagingBundle."""
    now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    default_loc = ctx.rules.get("defaultLocationId") or ""
    if default_loc and default_loc not in ctx.locations_by_id:
        default_loc = ""

    existing_month = ctx.transactions_by_month.get(month, [])

    # Stage 2A: Pair inter-account transfers across dropped statements
    paired_transfers, remaining = _pair_transfers(drop.entries, ctx)

    # Filter out paired transfers that are already present in existing_month
    existing_flows = _existing_flows(existing_month, ctx)
    auto_ready: list[dict[str, Any]] = []
    already_present = 0
    for pt in paired_transfers:
        dup = any(
            fl["sourceId"] == pt["sourceId"]
            and fl["direction"] == "debit"
            and abs(fl["amount"] - pt["amount"]) <= 0.01
            and _days_between(fl["date"], pt["date"]) <= 1
            for fl in existing_flows
        )
        if dup:
            already_present += 1
        else:
            auto_ready.append(pt)

    # Stage 2B: Deduplicate remaining entries against existing YYYY-MM.json
    fresh_entries, dedup_count, true_ups = _dedupe_against_existing(remaining, existing_month, ctx)
    already_present += dedup_count

    issues: list[StagedIssue] = []
    active_portals: set[str] = set()

    # Consolidate 2+ fresh micro-cashback credits on the same wallet source into 1 clean monthly row
    cb_groups: dict[str, list[RawEntry]] = defaultdict(list)
    non_cb_entries: list[RawEntry] = []
    for entry in fresh_entries:
        src_kind = ctx.sources_by_id.get(entry.source_id, {}).get("kind")
        if entry.direction == "credit" and src_kind == "wallet" and _CASHBACK_RE.search(entry.narration):
            cb_groups[entry.source_id].append(entry)
        else:
            non_cb_entries.append(entry)

    for src_id, cb_list in cb_groups.items():
        if len(cb_list) == 1:
            non_cb_entries.append(cb_list[0])
            continue
        if "income" in ctx.types_by_id and "income-other" in ctx.categories_by_id:
            total_cb = round(sum(x.amount for x in cb_list), 2)
            latest_date = max(x.date for x in cb_list)
            earliest_date = min(x.date for x in cb_list)
            src_name = ctx.sources_by_id.get(src_id, {}).get("name", src_id)
            t_cb_agg: dict[str, Any] = {
                "id": _det_id(f"auto:cashback-agg:{month}:{src_id}"),
                "date": latest_date,
                "amount": total_cb,
                "typeId": "income",
                "categoryId": "income-other",
                "sourceId": src_id,
                "description": f"{src_name} Cashbacks",
                "notes": f"Consolidated {len(cb_list)} cashback credits ({earliest_date} to {latest_date})",
                "createdAt": now,
                "updatedAt": now,
            }
            if "cashback-rewards" in ctx.subcategories_by_id:
                t_cb_agg["subcategoryId"] = "cashback-rewards"
            if "online" in ctx.tags_by_id:
                t_cb_agg["tags"] = ["online"]
            auto_ready.append(t_cb_agg)
        else:
            non_cb_entries.extend(cb_list)

    # Stage 3: Deterministic classification + receipt matching
    for entry in non_cb_entries:
        matched_rcpts = _match_receipts(entry, drop.receipts)
        rule = _match_narration_rule(entry, ctx)
        merchant = _match_merchant(entry.narration, ctx)

        # Special handling for Splitwise entries where user paid (requires splitting personal + transfer->splitwise)
        if entry.origin_parser == "splitwise":
            meta = entry.meta
            if meta.get("is_payment") or float(meta.get("paid_share") or 0) > 0:
                fb_type, fb_cat, fb_sub = _pick_default_ids(ctx, entry.direction)
                fallback = {
                    "id": _det_id(f"issue:{entry.entry_id}"),
                    "date": entry.date,
                    "amount": entry.amount,
                    "typeId": fb_type,
                    "categoryId": fb_cat,
                    **({"subcategoryId": fb_sub} if fb_sub else {}),
                    "sourceId": entry.source_id,
                    "description": entry.narration,
                    "notes": f"Splitwise #{meta.get('splitwise_id')} · paid={meta.get('paid_share')} owed={meta.get('owed_share')} net={meta.get('net_balance')}",
                    "needsReview": True,
                    "reviewReason": "Splitwise shared expense/settlement — confirm paired bank/wallet split",
                    "createdAt": now,
                    "updatedAt": now,
                }
                issues.append(
                    StagedIssue(
                        issue_id=f"iss-{entry.entry_id}",
                        kind="splitwise_split",
                        reason="Splitwise shared expense or settlement — needs pairing with bank/CC/wallet entry",
                        entry=entry,
                        fallback_transaction=fallback,
                        matched_receipts=matched_rcpts,
                        similar_history=_similar_history(entry, None, ctx, month),
                        portal_hint="splitwise",
                    )
                )
                continue

        # Built-in wallet cashback credit
        if (
            entry.direction == "credit"
            and _CASHBACK_RE.search(entry.narration)
            and "income" in ctx.types_by_id
            and "income-other" in ctx.categories_by_id
        ):
            t_cb: dict[str, Any] = {
                "id": _det_id(f"auto:{entry.entry_id}"),
                "date": entry.date,
                "amount": entry.amount,
                "typeId": "income",
                "categoryId": "income-other",
                "sourceId": entry.source_id,
                "description": entry.narration,
                "createdAt": now,
                "updatedAt": now,
            }
            if "cashback-rewards" in ctx.subcategories_by_id:
                t_cb["subcategoryId"] = "cashback-rewards"
            if "online" in ctx.tags_by_id:
                t_cb["tags"] = ["online"]
            auto_ready.append(t_cb)
            continue

        # Rule match (highest priority)
        if rule:
            t_rule: dict[str, Any] = {
                "id": _det_id(f"auto:{entry.entry_id}"),
                "date": entry.date,
                "amount": entry.amount,
                "typeId": rule["typeId"],
                "categoryId": rule["categoryId"],
                "sourceId": entry.source_id,
                "description": rule.get("description") or entry.narration,
                "createdAt": now,
                "updatedAt": now,
            }
            if rule.get("subcategoryId"):
                t_rule["subcategoryId"] = rule["subcategoryId"]
            if rule.get("toSourceId"):
                t_rule["toSourceId"] = rule["toSourceId"]
            if rule.get("merchantId") and rule["merchantId"] in ctx.merchants_by_id:
                t_rule["merchantId"] = rule["merchantId"]
            if rule.get("tags"):
                t_rule["tags"] = [tg for tg in rule["tags"] if tg in ctx.tags_by_id]
            elif "online" in ctx.tags_by_id:
                t_rule["tags"] = ["online"]
            loc = rule.get("locationId") or default_loc
            if loc and loc in ctx.locations_by_id:
                t_rule["locationId"] = loc
            if matched_rcpts:
                r0 = matched_rcpts[0]
                if r0.summary:
                    t_rule["description"] = r0.summary
                if r0.order_id:
                    t_rule["notes"] = f"{r0.vendor.title()} Order #{r0.order_id}"
            auto_ready.append(t_rule)
            continue

        # Merchant alias match
        if merchant and merchant.get("categoryId") in ctx.categories_by_id:
            mid = merchant["id"]
            cat = ctx.categories_by_id[merchant["categoryId"]]
            type_id = cat["typeId"]
            is_credit_refund = entry.direction == "credit" and ctx.types_by_id.get(type_id, {}).get("kind") == "expense"

            base_txn: dict[str, Any] = {
                "id": _det_id(f"auto:{entry.entry_id}"),
                "date": entry.date,
                "amount": entry.amount,
                "typeId": type_id,
                "categoryId": cat["id"],
                "sourceId": entry.source_id,
                "merchantId": mid,
                "description": merchant["name"],
                "createdAt": now,
                "updatedAt": now,
            }
            if merchant.get("subcategoryId") and merchant["subcategoryId"] in ctx.subcategories_by_id:
                base_txn["subcategoryId"] = merchant["subcategoryId"]
            if is_credit_refund:
                base_txn["refund"] = True
            if "online" in ctx.tags_by_id:
                base_txn["tags"] = ["online"]
            if default_loc:
                base_txn["locationId"] = default_loc

            # Enrich from matched receipt if available
            if matched_rcpts:
                r0 = matched_rcpts[0]
                if r0.summary:
                    base_txn["description"] = r0.summary
                if r0.order_id:
                    base_txn["notes"] = f"{merchant['name']} Order #{r0.order_id}"

            # Multi-item portal merchants need itemized splitting unless we have a single-item receipt
            if mid in MULTI_ITEM_MERCHANTS:
                if matched_rcpts and len(matched_rcpts[0].items) == 1:
                    base_txn["description"] = matched_rcpts[0].items[0].title
                    auto_ready.append(base_txn)
                elif matched_rcpts and len(matched_rcpts[0].items) > 1:
                    active_portals.add(mid)
                    issues.append(
                        StagedIssue(
                            issue_id=f"iss-{entry.entry_id}",
                            kind="multi_item_split",
                            reason=f"{merchant['name']} order has {len(matched_rcpts[0].items)} items — split by category",
                            entry=entry,
                            fallback_transaction={**base_txn, "needsReview": True, "reviewReason": f"{merchant['name']} multi-item order — split or confirm"},
                            matched_receipts=matched_rcpts,
                            similar_history=_similar_history(entry, mid, ctx, month),
                            portal_hint=mid,
                        )
                    )
                else:
                    active_portals.add(mid)
                    issues.append(
                        StagedIssue(
                            issue_id=f"iss-{entry.entry_id}",
                            kind="missing_receipt",
                            reason=f"{merchant['name']} order without itemized receipt — check Gmail or export portal",
                            entry=entry,
                            fallback_transaction={**base_txn, "needsReview": True, "reviewReason": f"{merchant['name']} order — confirm items/category"},
                            matched_receipts=[],
                            similar_history=_similar_history(entry, mid, ctx, month),
                            portal_hint=mid,
                        )
                    )
                continue

            # Single-order portals (Zomato/Swiggy/Uber/District) without receipt -> still flag portal hint if no receipt, or auto-ready if receipt matched
            if mid in SINGLE_ORDER_PORTALS and not matched_rcpts:
                active_portals.add(mid)

            auto_ready.append(base_txn)
            continue

        # Receipt matched even without a merchant alias (e.g. Uber driver UPI name on MobiKwik!)
        if matched_rcpts:
            r0 = matched_rcpts[0]
            rcpt_merch = ctx.merchants_by_id.get(r0.vendor)
            if rcpt_merch and rcpt_merch.get("categoryId") in ctx.categories_by_id:
                cat = ctx.categories_by_id[rcpt_merch["categoryId"]]
                t_rcpt: dict[str, Any] = {
                    "id": _det_id(f"auto:{entry.entry_id}"),
                    "date": entry.date,
                    "amount": entry.amount,
                    "typeId": cat["typeId"],
                    "categoryId": cat["id"],
                    "sourceId": entry.source_id,
                    "merchantId": rcpt_merch["id"],
                    "description": r0.summary or f"{rcpt_merch['name']} ({entry.narration})",
                    "createdAt": now,
                    "updatedAt": now,
                }
                if rcpt_merch.get("subcategoryId") in ctx.subcategories_by_id:
                    t_rcpt["subcategoryId"] = rcpt_merch["subcategoryId"]
                if r0.order_id:
                    t_rcpt["notes"] = f"{rcpt_merch['name']} #{r0.order_id}"
                if "online" in ctx.tags_by_id:
                    t_rcpt["tags"] = ["online"]
                if default_loc:
                    t_rcpt["locationId"] = default_loc
                auto_ready.append(t_rcpt)
                continue

        # Unclassified -> Stage 4 issue with safe fallback transaction for Review tab
        fb_type, fb_cat, fb_sub = _pick_default_ids(ctx, entry.direction)
        is_transfer_like = bool(_TRANSFER_HINT_RE.search(entry.narration))
        kind = "ambiguous_transfer" if is_transfer_like else "unclassified"
        reason = (
            "Looks like an unpaired transfer/payment — confirm whether inter-account transfer or expense"
            if is_transfer_like
            else f"Unrecognized statement narration: {entry.narration[:80]}"
        )
        fallback: dict[str, Any] = {
            "id": _det_id(f"issue:{entry.entry_id}"),
            "date": entry.date,
            "amount": entry.amount,
            "typeId": fb_type,
            "categoryId": fb_cat,
            "sourceId": entry.source_id,
            "description": entry.narration[:90],
            "notes": f"Statement ({entry.origin_file}): {entry.narration}",
            "needsReview": True,
            "reviewReason": reason,
            "createdAt": now,
            "updatedAt": now,
        }
        if fb_sub:
            fallback["subcategoryId"] = fb_sub
        if default_loc:
            fallback["locationId"] = default_loc
        if "online" in ctx.tags_by_id:
            fallback["tags"] = ["online"]

        issues.append(
            StagedIssue(
                issue_id=f"iss-{entry.entry_id}",
                kind=kind,
                reason=reason,
                entry=entry,
                fallback_transaction=fallback,
                matched_receipts=matched_rcpts,
                similar_history=_similar_history(entry, None, ctx, month),
            )
        )

    return StagingBundle(
        version=1,
        month=month,
        created_at=now,
        data_dir=str(ctx.data_dir),
        drop_dir=str(drop_dir) if drop_dir else None,
        files_parsed=drop.files_parsed,
        statement_summaries=drop.summaries,
        already_present_count=already_present,
        true_ups=true_ups,
        auto_ready=auto_ready,
        issues=issues,
        active_portals=sorted(active_portals),
        hisab_notes=drop.hisab_notes,
    )


def bootstrap_rules(ctx: DataContext) -> Path:
    """Generate a starter private data/reconcile-rules.json from existing transaction history."""
    loc_counts = Counter(t.get("locationId") for t in ctx.all_transactions if t.get("locationId"))
    default_loc = loc_counts.most_common(1)[0][0] if loc_counts else ""
    src_ids = resolve_source_ids(ctx)

    # Preserve any manually added rules
    existing_rules = list(ctx.rules.get("narrationRules", []))
    out = {
        "version": 1,
        "defaultLocationId": ctx.rules.get("defaultLocationId") or default_loc,
        "sourceIds": {**src_ids, **ctx.rules.get("sourceIds", {})},
        "narrationRules": existing_rules,
    }
    path = ctx.data_dir / "reconcile-rules.json"
    write_json(path, out)
    return path
