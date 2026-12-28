"""CLI entry point for Expen-saur monthly reconciliation.

Usage:
  npm run reconcile -- stage 2027-01 --drop ~/Downloads/expen-saur-drop/2027-01
  npm run reconcile -- commit 2027-01
  npm run reconcile -- run 2027-01 --drop ~/Downloads/expen-saur-drop/2027-01 --ai=none
  npm run reconcile -- run 2027-01 --drop ~/Downloads/expen-saur-drop/2027-01 --ai=copilot
  npm run reconcile -- verify
  npm run reconcile -- bootstrap-rules
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from reconcile.ai_boundary import resolve_none, run_external_ai_resolver, write_staging_artifacts
from reconcile.commit import commit_stage
from reconcile.engine import bootstrap_rules, build_staging_bundle
from reconcile.gmail_fetch import authorize_profile, fetch_month_gmail, list_labels, print_setup_guide
from reconcile.gmail_parsers import recommended_gmail_filter_query
from reconcile.loader import load_data_context, resolve_data_dir, write_json
from reconcile.parsers import load_drop_folder
from reconcile.validator import account_balances, format_parity_report, validate_transactions


def _stage_dir(month: str, custom: str | None = None) -> Path:
    if custom:
        return Path(custom).expanduser().resolve()
    return (Path.cwd() / ".reconcile" / month).resolve()


def _default_drop_dir(month: str, custom: str | None = None) -> Path:
    if custom:
        return Path(custom).expanduser().resolve()
    return (Path.home() / "Downloads" / "expen-saur-drop" / month).resolve()


def cmd_verify(args: argparse.Namespace) -> int:
    data_dir = resolve_data_dir(args.data)
    ctx = load_data_context(data_dir)
    errors = validate_transactions(ctx)
    total = len(ctx.all_transactions)
    flagged = sum(1 for t in ctx.all_transactions if t.get("needsReview"))
    print(f"Validated {total} transactions across {len(ctx.transactions_by_month)} month(s) in {data_dir}")
    print(f"Needs review: {flagged} | Validation errors: {len(errors)}")
    if errors:
        print("\nErrors:")
        for err in errors[:30]:
            print(f"  - {err}")
        if len(errors) > 30:
            print(f"  ... and {len(errors) - 30} more")
    print("\nAccount Balances:")
    print(format_parity_report(account_balances(ctx)))
    return 1 if errors else 0


def cmd_bootstrap_rules(args: argparse.Namespace) -> int:
    data_dir = resolve_data_dir(args.data)
    ctx = load_data_context(data_dir)
    path = bootstrap_rules(ctx)
    print(f"Wrote starter rules to {path}")
    return 0


def cmd_stage(args: argparse.Namespace) -> int:
    data_dir = resolve_data_dir(args.data)
    drop_dir = _default_drop_dir(args.month, args.drop)
    sdir = _stage_dir(args.month, args.stage_dir)

    if getattr(args, "gmail", False):
        g_res = fetch_month_gmail(args.month, drop_dir, profile=getattr(args, "gmail_profile", None))
        print(
            f"Gmail harvested: {g_res['receipts_extracted']} receipt(s), "
            f"{len(g_res['attachments_saved'])} attachment(s) from {g_res['profiles_scanned']}"
        )

    ctx = load_data_context(data_dir)
    drop = load_drop_folder(drop_dir, ctx, target_month=args.month)
    bundle = build_staging_bundle(args.month, ctx, drop, drop_dir=drop_dir)
    staging_path, report_path = write_staging_artifacts(bundle, sdir)

    print(f"Staged {args.month} from {drop_dir}")
    print(f"  Files parsed      : {len(drop.files_parsed)}")
    if drop.unrecognized_files:
        print(f"  Unrecognized      : {', '.join(drop.unrecognized_files)}")
    print(f"  Already in ledger : {bundle.already_present_count}")
    print(f"  Paisa true-ups    : {len(bundle.true_ups)}")
    print(f"  Auto-ready        : {len(bundle.auto_ready)}")
    print(f"  Open issues       : {len(bundle.issues)}")
    if bundle.active_portals:
        print(f"  Active portals    : {', '.join(bundle.active_portals)}")
    print(f"  Staging JSON      : {staging_path}")
    print(f"  Summary Report    : {report_path}")
    return 0


def cmd_commit(args: argparse.Namespace) -> int:
    data_dir = resolve_data_dir(args.data)
    sdir = _stage_dir(args.month, args.stage_dir)
    report = commit_stage(
        data_dir,
        sdir,
        dry_run=args.dry_run,
        fallback_review=not args.strict,
        apply_learned=not args.no_learn,
    )
    print(f"Commit summary for {report.month} ({'DRY RUN' if args.dry_run else 'WRITTEN'}):")
    print(f"  Auto-ready added  : {report.added_auto}")
    print(f"  AI-resolved added : {report.added_resolved}")
    print(f"  Queued for Review : {report.added_review}")
    print(f"  True-ups applied  : {report.true_ups_applied}")
    print(f"  Skipped issues    : {report.skipped_issues}")
    if report.learned_rules_added:
        print(f"  New rules learned : {report.learned_rules_added}")
    if report.validation_errors:
        print(f"\nValidation FAILED ({len(report.validation_errors)} error(s)) — nothing written:")
        for e in report.validation_errors[:25]:
            print(f"  - {e}")
        return 1
    if report.written_path:
        print(f"  Updated file      : {report.written_path}")
    print("\nAccount Balance Parity:")
    print(report.parity_text)
    return 0


def cmd_run(args: argparse.Namespace) -> int:
    data_dir = resolve_data_dir(args.data)
    drop_dir = _default_drop_dir(args.month, args.drop)
    sdir = _stage_dir(args.month, args.stage_dir)

    if getattr(args, "gmail", False):
        g_res = fetch_month_gmail(args.month, drop_dir, profile=getattr(args, "gmail_profile", None))
        print(
            f"Gmail harvested: {g_res['receipts_extracted']} receipt(s), "
            f"{len(g_res['attachments_saved'])} attachment(s) from {g_res['profiles_scanned']}"
        )

    ctx = load_data_context(data_dir)
    drop = load_drop_folder(drop_dir, ctx, target_month=args.month)
    bundle = build_staging_bundle(args.month, ctx, drop, drop_dir=drop_dir)
    staging_path, report_path = write_staging_artifacts(bundle, sdir)
    resolutions_path = sdir / "resolutions.json"

    ai_mode = (args.ai or "copilot").strip()
    if ai_mode == "none":
        write_json(resolutions_path, resolve_none(bundle))
    elif ai_mode == "copilot":
        print(f"Staged {args.month} ({len(bundle.auto_ready)} auto-ready, {len(bundle.issues)} open issue(s)).")
        print(f"Report  : {report_path}")
        print(f"Staging : {staging_path}")
        if bundle.issues:
            print("\nAI mode is 'copilot': ask VS Code Copilot to resolve staging.json -> resolutions.json,")
            print(f"then run: npm run reconcile -- commit {args.month}")
            return 0
    elif ai_mode.startswith("cmd:"):
        run_external_ai_resolver(ai_mode[4:].strip(), staging_path, resolutions_path)
    else:
        print(f"Unknown --ai mode: {ai_mode!r}. Expected 'none', 'copilot', or 'cmd:<command>'.", file=sys.stderr)
        return 2

    commit_args = argparse.Namespace(
        month=args.month,
        data=args.data,
        stage_dir=str(sdir),
        dry_run=args.dry_run,
        strict=False,
        no_learn=False,
    )
    return cmd_commit(commit_args)


def cmd_gmail_setup(_args: argparse.Namespace) -> int:
    print(print_setup_guide())
    return 0


def cmd_gmail_filter_query(_args: argparse.Namespace) -> int:
    print(recommended_gmail_filter_query())
    return 0


def cmd_gmail_auth(args: argparse.Namespace) -> int:
    senders = [s.strip() for s in args.senders.split(",") if s.strip()] if args.senders else None
    info = authorize_profile(
        args.profile,
        label=args.label,
        dedicated_finance=args.dedicated_finance,
        senders=senders,
        no_browser=args.no_browser,
    )
    print(f"Authorized Gmail profile '{info['profile']}' ({info['email']}) [read-only]")
    print(f"  Label filter      : {info['label'] or '(none)'}")
    print(f"  Dedicated finance : {info['dedicated_finance']}")
    if info["user_labels_if_unmatched"]:
        print("  Warning: requested label was not found. Available user labels:")
        for lb in info["user_labels_if_unmatched"]:
            print(f"    - {lb}")
    return 0


def cmd_gmail_labels(args: argparse.Namespace) -> int:
    labels = list_labels(args.profile)
    for lb in labels:
        if lb["type"] == "user" or args.all:
            print(f"  {lb['name']} ({lb['id']})")
    return 0


def cmd_gmail_fetch(args: argparse.Namespace) -> int:
    drop_dir = _default_drop_dir(args.month, args.drop)
    res = fetch_month_gmail(args.month, drop_dir, profile=args.profile)
    print(f"Gmail fetch complete for {res['month']}:")
    for prof, cnt in res["profiles_scanned"].items():
        print(f"  Profile '{prof}': {cnt} message(s) scanned")
    print(f"  Receipts extracted : {res['receipts_extracted']} -> {res['bundle_path']}")
    print(f"  Attachments saved  : {len(res['attachments_saved'])}")
    for fn in res["attachments_saved"]:
        print(f"    - {fn}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="reconcile", description="Expen-saur monthly statement reconciliation CLI")
    sub = p.add_subparsers(dest="cmd", required=True)

    p_verify = sub.add_parser("verify", help="Validate all transactions and print account balances")
    p_verify.add_argument("--data", help="Path to data directory (default: EXPENSAUR_DATA_DIR or ./data)")
    p_verify.set_defaults(func=cmd_verify)

    p_boot = sub.add_parser("bootstrap-rules", help="Generate starter data/reconcile-rules.json from history")
    p_boot.add_argument("--data", help="Path to data directory")
    p_boot.set_defaults(func=cmd_bootstrap_rules)

    p_stage = sub.add_parser("stage", help="Parse drop folder & run deterministic rules into .reconcile/<month>/")
    p_stage.add_argument("month", help="Target month YYYY-MM")
    p_stage.add_argument("--drop", help="Drop folder path (default: ~/Downloads/expen-saur-drop/<month>)")
    p_stage.add_argument("--data", help="Path to data directory")
    p_stage.add_argument("--stage-dir", help="Custom staging output directory")
    p_stage.add_argument("--gmail", action="store_true", help="Harvest Gmail receipts & statements into drop folder first")
    p_stage.add_argument("--gmail-profile", help="Restrict --gmail harvest to one named profile")
    p_stage.set_defaults(func=cmd_stage)

    p_commit = sub.add_parser("commit", help="Merge staging.json + resolutions.json into data/transactions/<month>.json")
    p_commit.add_argument("month", help="Target month YYYY-MM")
    p_commit.add_argument("--data", help="Path to data directory")
    p_commit.add_argument("--stage-dir", help="Custom staging directory")
    p_commit.add_argument("--dry-run", action="store_true", help="Validate and show parity without writing files")
    p_commit.add_argument("--strict", action="store_true", help="Fail instead of falling back to needsReview on unresolved issues")
    p_commit.add_argument("--no-learn", action="store_true", help="Do not persist learned_rule entries to reconcile-rules.json")
    p_commit.set_defaults(func=cmd_commit)

    p_run = sub.add_parser("run", help="Run full pipeline with pluggable AI (--ai=none | copilot | cmd:<bin>)")
    p_run.add_argument("month", help="Target month YYYY-MM")
    p_run.add_argument("--drop", help="Drop folder path (default: ~/Downloads/expen-saur-drop/<month>)")
    p_run.add_argument("--ai", default="copilot", help="AI resolver mode: none | copilot | cmd:<command>")
    p_run.add_argument("--data", help="Path to data directory")
    p_run.add_argument("--stage-dir", help="Custom staging directory")
    p_run.add_argument("--gmail", action="store_true", help="Harvest Gmail receipts & statements into drop folder first")
    p_run.add_argument("--gmail-profile", help="Restrict --gmail harvest to one named profile")
    p_run.add_argument("--dry-run", action="store_true", help="Validate and show parity without writing files")
    p_run.set_defaults(func=cmd_run)

    p_gmail = sub.add_parser("gmail", help="Multi-account read-only Gmail API receipt & statement harvester")
    gsub = p_gmail.add_subparsers(dest="gmail_cmd", required=True)

    g_setup = gsub.add_parser("setup", help="Print step-by-step free Google Cloud OAuth setup guide")
    g_setup.set_defaults(func=cmd_gmail_setup)

    g_fq = gsub.add_parser("filter-query", help="Print up-to-date Gmail Filter From query for finance receipts")
    g_fq.set_defaults(func=cmd_gmail_filter_query)

    g_auth = gsub.add_parser("auth", help="Authorize a Gmail profile (gmail.readonly only)")
    g_auth.add_argument("profile", help="Profile name, e.g. 'primary' or 'finance'")
    g_auth.add_argument("--label", help="Restrict scanning strictly to this Gmail label (e.g. hisab-kitab)")
    g_auth.add_argument("--dedicated-finance", action="store_true", help="Mark this mailbox as a dedicated finance-only Gmail account")
    g_auth.add_argument("--senders", help="Optional comma-separated sender domains allowlist")
    g_auth.add_argument("--no-browser", action="store_true", help="Print OAuth URL instead of auto-opening default browser")
    g_auth.set_defaults(func=cmd_gmail_auth)

    g_labels = gsub.add_parser("labels", help="List user labels on an authorized Gmail profile")
    g_labels.add_argument("profile", help="Profile name")
    g_labels.add_argument("--all", action="store_true", help="Include system labels")
    g_labels.set_defaults(func=cmd_gmail_labels)

    g_fetch = gsub.add_parser("fetch", help="Fetch receipts & statement attachments for a month into drop folder")
    g_fetch.add_argument("month", help="Target month YYYY-MM")
    g_fetch.add_argument("--profile", help="Fetch only this profile (default: all configured profiles)")
    g_fetch.add_argument("--drop", help="Drop folder path (default: ~/Downloads/expen-saur-drop/<month>)")
    g_fetch.set_defaults(func=cmd_gmail_fetch)

    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
