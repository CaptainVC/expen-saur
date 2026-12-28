"""Stage 5: Deterministically merge auto_ready + resolutions into data/transactions/YYYY-MM.json."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from reconcile.loader import DataContext, load_data_context, save_month_transactions, write_json
from reconcile.models import StatementSummary
from reconcile.validator import account_balances, format_parity_report, validate_transactions


@dataclass
class CommitReport:
    month: str
    added_auto: int
    added_resolved: int
    added_review: int
    true_ups_applied: int
    skipped_issues: int
    learned_rules_added: int
    validation_errors: list[str]
    parity_text: str
    written_path: Path | None


def _clean_transaction(txn: dict[str, Any], now: str) -> dict[str, Any]:
    out = dict(txn)
    out.setdefault("createdAt", now)
    out["updatedAt"] = now
    out["amount"] = round(float(out["amount"]), 2)
    # Remove empty optional fields so JSON stays tidy
    for opt in ("subcategoryId", "toSourceId", "merchantId", "payee", "description", "notes", "locationId", "personId", "reimbursementKind", "reimbursementSubcategoryId", "reviewReason"):
        if opt in out and (out[opt] is None or out[opt] == ""):
            del out[opt]
    if "tags" in out and not out["tags"]:
        del out["tags"]
    if out.get("needsReview") is False:
        del out["needsReview"]
        out.pop("reviewReason", None)
    return out


def commit_stage(
    data_dir: Path,
    stage_dir: Path,
    *,
    dry_run: bool = False,
    fallback_review: bool = True,
    apply_learned: bool = True,
) -> CommitReport:
    staging_path = stage_dir / "staging.json"
    if not staging_path.exists():
        raise FileNotFoundError(f"Missing staging bundle: {staging_path}")
    staging = json.loads(staging_path.read_text(encoding="utf-8"))
    month = staging["month"]

    resolutions_path = stage_dir / "resolutions.json"
    resolutions_by_id: dict[str, dict[str, Any]] = {}
    if resolutions_path.exists():
        res_doc = json.loads(resolutions_path.read_text(encoding="utf-8"))
        for r in res_doc.get("resolutions", []):
            resolutions_by_id[r["issue_id"]] = r

    ctx: DataContext = load_data_context(data_dir)
    now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    existing = [dict(t) for t in ctx.transactions_by_month.get(month, [])]
    existing_by_id = {t["id"]: t for t in existing if t.get("id")}

    # 1. Apply exact-paisa true-ups to existing transactions
    true_ups_applied = 0
    for tu in staging.get("true_ups", []):
        target = existing_by_id.get(tu.get("existing_id", ""))
        if not target:
            continue
        target["amount"] = round(float(tu["new_amount"]), 2)
        target["updatedAt"] = now
        true_ups_applied += 1

    # 2. Merge deterministic auto_ready transactions
    added_auto = 0
    for t in staging.get("auto_ready", []):
        cleaned = _clean_transaction(t, now)
        if cleaned["id"] in existing_by_id:
            continue
        existing.append(cleaned)
        existing_by_id[cleaned["id"]] = cleaned
        added_auto += 1

    # 3. Merge Stage 4 resolutions (with guaranteed fallback to Review tab for unaddressed issues)
    added_resolved = 0
    added_review = 0
    skipped_issues = 0
    learned_rules: list[dict[str, Any]] = []

    for issue in staging.get("issues", []):
        iid = issue["issue_id"]
        res = resolutions_by_id.get(iid)
        if res is None:
            if not fallback_review:
                raise ValueError(f"Unresolved issue '{iid}' and fallback_review=False")
            fb = _clean_transaction(
                {**issue["fallback_transaction"], "needsReview": True, "reviewReason": issue["reason"]},
                now,
            )
            if fb["id"] not in existing_by_id:
                existing.append(fb)
                existing_by_id[fb["id"]] = fb
                added_review += 1
            continue

        if res.get("learned_rule"):
            learned_rules.append(res["learned_rule"])

        action = res.get("action", "replace")
        if action == "skip":
            skipped_issues += 1
            continue

        txns = res.get("transactions") or []
        if not txns and action == "review":
            txns = [{**issue["fallback_transaction"], "needsReview": True, "reviewReason": res.get("review_reason") or issue["reason"]}]

        for raw_t in txns:
            t_copy = dict(raw_t)
            if action == "review":
                t_copy["needsReview"] = True
                t_copy.setdefault("reviewReason", res.get("review_reason") or issue["reason"])
            cleaned = _clean_transaction(t_copy, now)
            if cleaned["id"] in existing_by_id:
                continue
            existing.append(cleaned)
            existing_by_id[cleaned["id"]] = cleaned
            if cleaned.get("needsReview"):
                added_review += 1
            else:
                added_resolved += 1

    # 4. Validate the merged dataset BEFORE touching disk
    merged_by_month = dict(ctx.transactions_by_month)
    merged_by_month[month] = existing
    errors = validate_transactions(ctx, merged_by_month)

    all_merged: list[dict[str, Any]] = []
    for m in sorted(merged_by_month):
        all_merged.extend(merged_by_month[m])

    summaries = [StatementSummary(**s) for s in staging.get("statement_summaries", [])]
    balances = account_balances(ctx, all_merged)
    parity_text = format_parity_report(balances, summaries)

    written_path: Path | None = None
    learned_added = 0
    if not errors and not dry_run:
        written_path = save_month_transactions(data_dir, month, existing)
        if apply_learned and learned_rules:
            rules_path = data_dir / "reconcile-rules.json"
            rules_doc = dict(ctx.rules)
            existing_rules = list(rules_doc.get("narrationRules", []))
            existing_patterns = {r.get("pattern") for r in existing_rules}
            for lr in learned_rules:
                if lr.get("pattern") and lr["pattern"] not in existing_patterns:
                    existing_rules.append(lr)
                    existing_patterns.add(lr["pattern"])
                    learned_added += 1
            if learned_added:
                rules_doc["narrationRules"] = existing_rules
                write_json(rules_path, rules_doc)

    return CommitReport(
        month=month,
        added_auto=added_auto,
        added_resolved=added_resolved,
        added_review=added_review,
        true_ups_applied=true_ups_applied,
        skipped_issues=skipped_issues,
        learned_rules_added=learned_added,
        validation_errors=errors,
        parity_text=parity_text,
        written_path=written_path,
    )
