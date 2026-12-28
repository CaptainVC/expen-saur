"""Pluggable AI boundary between Stage 3 (deterministic staging) and Stage 5 (commit).

Supported modes:
  - none      : 100% deterministic. Every StagedIssue uses its fallback_transaction with
                needsReview=True and reviewReason so it lands in the app's Review tab.
  - copilot   : Writes staging.json + REPORT.md and pauses for VS Code Copilot (or a human)
                to inspect issues and write resolutions.json before running `commit`.
  - cmd:<bin> : Invokes any external resolver command: `<bin> <staging.json> <resolutions.json>`.
"""

from __future__ import annotations

import shlex
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from reconcile.loader import write_json
from reconcile.models import ResolutionItem, StagingBundle


def resolve_none(bundle: StagingBundle) -> dict[str, Any]:
    """Deterministic no-AI resolver: ingest every unresolved issue into the app's Review tab."""
    items: list[dict[str, Any]] = []
    for issue in bundle.issues:
        txn = dict(issue.fallback_transaction)
        txn["needsReview"] = True
        txn["reviewReason"] = issue.reason
        items.append(
            ResolutionItem(
                issue_id=issue.issue_id,
                action="review",
                transactions=[txn],
                review_reason=issue.reason,
            ).to_dict()
        )
    return {
        "version": 1,
        "month": bundle.month,
        "resolver": "none",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "resolutions": items,
    }


def render_stage_report(bundle: StagingBundle, stage_dir: Path) -> str:
    lines = [
        f"# Expen-saur Reconcile Staging — {bundle.month}",
        "",
        f"- **Generated:** {bundle.created_at}",
        f"- **Drop folder:** `{bundle.drop_dir or '(none)'}`",
        f"- **Files parsed:** {len(bundle.files_parsed)}",
        f"- **Already in ledger (deduped):** {bundle.already_present_count}",
        f"- **Exact-paisa true-ups:** {len(bundle.true_ups)}",
        f"- **Auto-ready (high confidence):** {len(bundle.auto_ready)}",
        f"- **Open issues for AI / Review:** {len(bundle.issues)}",
        "",
    ]

    if bundle.files_parsed:
        lines.append("## Parsed Files")
        for fp in bundle.files_parsed:
            detail = ", ".join(f"{k}={v}" for k, v in fp.items() if k != "file")
            lines.append(f"- `{fp['file']}` ({detail})")
        lines.append("")

    if bundle.active_portals:
        lines.append("## Portals With Unmatched / Unsplit Activity This Month")
        lines.append("Only export/log into these portals if you want itemized splits before committing:")
        for p in bundle.active_portals:
            lines.append(f"- `{p}`")
        lines.append("")

    if bundle.issues:
        lines.append("## Open Issues")
        for idx, issue in enumerate(bundle.issues, start=1):
            e = issue.entry
            rcpt_note = f" · {len(issue.matched_receipts)} receipt(s) attached" if issue.matched_receipts else ""
            lines.append(
                f"{idx}. **`{issue.issue_id}`** [{issue.kind}] {e.date} · `{e.source_id}` · ₹{e.amount:,.2f} ({e.direction}) — {e.narration}"
            )
            lines.append(f"   - Reason: {issue.reason}{rcpt_note}")
        lines.append("")

    lines.extend(
        [
            "## Next Step",
            f"- **With VS Code Copilot (AI ON):** Ask Copilot to resolve `{stage_dir / 'staging.json'}` into `{stage_dir / 'resolutions.json'}` (marking anything genuinely ambiguous with `needsReview: true`), then run `npm run reconcile -- commit {bundle.month}`.",
            f"- **Without AI (AI OFF):** Run `npm run reconcile -- commit {bundle.month} --fallback-review` (or `npm run reconcile -- run {bundle.month} --ai=none`).",
            "",
        ]
    )
    return "\n".join(lines)


def write_staging_artifacts(bundle: StagingBundle, stage_dir: Path) -> tuple[Path, Path]:
    stage_dir.mkdir(parents=True, exist_ok=True)
    staging_path = stage_dir / "staging.json"
    report_path = stage_dir / "REPORT.md"
    write_json(staging_path, bundle.to_dict())
    report_path.write_text(render_stage_report(bundle, stage_dir), encoding="utf-8")
    return staging_path, report_path


def run_external_ai_resolver(cmd_spec: str, staging_path: Path, resolutions_path: Path) -> None:
    cmd = [*shlex.split(cmd_spec), str(staging_path), str(resolutions_path)]
    proc = subprocess.run(cmd, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"External AI resolver failed (exit {proc.returncode}): {cmd_spec}")
    if not resolutions_path.exists():
        raise FileNotFoundError(f"External AI resolver did not produce {resolutions_path}")
