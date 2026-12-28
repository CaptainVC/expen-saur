"""Content-based file detection and drop-folder ingestion."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from reconcile.loader import DataContext
from reconcile.models import RawEntry, Receipt, StatementSummary
from reconcile.parsers.hdfc_bank import is_hdfc_bank, parse_hdfc_bank
from reconcile.parsers.hdfc_cc import is_hdfc_cc_csv, parse_hdfc_cc_csv
from reconcile.parsers.hisab import is_hisab_text, parse_hisab_text
from reconcile.parsers.mobikwik import is_mobikwik_pdf, parse_mobikwik_pdf
from reconcile.parsers.portals import is_receipt_bundle_json, parse_receipt_bundle
from reconcile.parsers.sbi_bank import is_sbi_bank, parse_sbi_bank
from reconcile.parsers.splitwise import is_splitwise_json, parse_splitwise_files


@dataclass
class DropFolderResult:
    entries: list[RawEntry] = field(default_factory=list)
    summaries: list[StatementSummary] = field(default_factory=list)
    receipts: list[Receipt] = field(default_factory=list)
    hisab_notes: list[dict[str, Any]] = field(default_factory=list)
    files_parsed: list[dict[str, Any]] = field(default_factory=list)
    unrecognized_files: list[str] = field(default_factory=list)


def resolve_source_ids(ctx: DataContext) -> dict[str, str]:
    """Map parser keys -> Expen-saur sourceId using reconcile-rules.json overrides or config.json heuristics."""
    configured: dict[str, str] = dict(ctx.rules.get("sourceIds", {}))
    sources = [s for s in ctx.config.get("sources", []) if not s.get("archived")]

    def pick(key: str, *, kind: str | None = None, keywords: tuple[str, ...] = ()) -> str:
        if key in configured and configured[key] in ctx.sources_by_id:
            return configured[key]
        for s in sources:
            if kind and s.get("kind") != kind:
                continue
            hay = f"{s.get('id', '')} {s.get('name', '')}".lower()
            if all(k in hay for k in keywords):
                return s["id"]
        for s in sources:
            if kind and s.get("kind") == kind:
                return s["id"]
        return key

    return {
        "hdfc_cc": pick("hdfc_cc", kind="credit_card", keywords=("hdfc",))
        if any("hdfc" in f"{s.get('id','')} {s.get('name','')}".lower() and s.get("kind") == "credit_card" for s in sources)
        else pick("hdfc_cc", kind="credit_card"),
        "hdfc_bank": pick("hdfc_bank", kind="bank", keywords=("hdfc",)),
        "sbi_bank": pick("sbi_bank", kind="bank", keywords=("sbi",)),
        "mobikwik": pick("mobikwik", kind="wallet", keywords=("mobikwik",)),
        "splitwise": pick("splitwise", kind="app_wallet", keywords=("splitwise",)),
    }


def load_drop_folder(
    drop_dir: Path,
    ctx: DataContext,
    target_month: str | None = None,
) -> DropFolderResult:
    result = DropFolderResult()
    if not drop_dir.exists():
        return result

    src_map = resolve_source_ids(ctx)
    splitwise_paths: list[Path] = []

    files = sorted(p for p in drop_dir.iterdir() if p.is_file() and not p.name.startswith("."))

    for path in files:
        if is_hdfc_cc_csv(path):
            rows, summary = parse_hdfc_cc_csv(path, src_map["hdfc_cc"])
            if target_month:
                rows = [r for r in rows if r.date.startswith(target_month)]
            result.entries.extend(rows)
            result.summaries.append(summary)
            result.files_parsed.append({"file": path.name, "parser": "hdfc_cc_csv", "sourceId": src_map["hdfc_cc"], "rows": len(rows)})
        elif is_hdfc_bank(path):
            rows, summary = parse_hdfc_bank(path, src_map["hdfc_bank"])
            if target_month:
                rows = [r for r in rows if r.date.startswith(target_month)]
            result.entries.extend(rows)
            result.summaries.append(summary)
            result.files_parsed.append({"file": path.name, "parser": "hdfc_bank", "sourceId": src_map["hdfc_bank"], "rows": len(rows)})
        elif is_sbi_bank(path):
            rows, summary = parse_sbi_bank(path, src_map["sbi_bank"])
            if target_month:
                rows = [r for r in rows if r.date.startswith(target_month)]
            result.entries.extend(rows)
            result.summaries.append(summary)
            result.files_parsed.append({"file": path.name, "parser": "sbi_bank", "sourceId": src_map["sbi_bank"], "rows": len(rows)})
        elif is_mobikwik_pdf(path):
            rows, summary = parse_mobikwik_pdf(path, src_map["mobikwik"])
            if target_month:
                rows = [r for r in rows if r.date.startswith(target_month)]
            result.entries.extend(rows)
            result.summaries.append(summary)
            result.files_parsed.append({"file": path.name, "parser": "mobikwik_pdf", "sourceId": src_map["mobikwik"], "rows": len(rows)})
        elif is_splitwise_json(path):
            splitwise_paths.append(path)
        elif is_receipt_bundle_json(path):
            rcpts = parse_receipt_bundle(path)
            result.receipts.extend(rcpts)
            result.files_parsed.append({"file": path.name, "parser": "receipt_bundle", "receipts": len(rcpts)})
        elif is_hisab_text(path):
            notes = parse_hisab_text(path)
            result.hisab_notes.extend(notes)
            result.files_parsed.append({"file": path.name, "parser": "hisab_text", "lines": len(notes)})
        else:
            result.unrecognized_files.append(path.name)

    if splitwise_paths:
        rows, summary = parse_splitwise_files(splitwise_paths, src_map["splitwise"], target_month=target_month)
        result.entries.extend(rows)
        if summary:
            result.summaries.append(summary)
        result.files_parsed.append(
            {
                "file": ", ".join(p.name for p in splitwise_paths),
                "parser": "splitwise",
                "sourceId": src_map["splitwise"],
                "rows": len(rows),
            }
        )

    return result
