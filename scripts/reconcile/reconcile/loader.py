"""Load and save Expen-saur data files from `data/` (or EXPENSAUR_DATA_DIR)."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass
class DataContext:
    data_dir: Path
    config: dict[str, Any]
    merchants: list[dict[str, Any]]
    rules: dict[str, Any]
    transactions_by_month: dict[str, list[dict[str, Any]]]

    @property
    def all_transactions(self) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for month in sorted(self.transactions_by_month):
            out.extend(self.transactions_by_month[month])
        return out

    @property
    def types_by_id(self) -> dict[str, dict[str, Any]]:
        return {x["id"]: x for x in self.config.get("types", [])}

    @property
    def categories_by_id(self) -> dict[str, dict[str, Any]]:
        return {x["id"]: x for x in self.config.get("categories", [])}

    @property
    def subcategories_by_id(self) -> dict[str, dict[str, Any]]:
        return {x["id"]: x for x in self.config.get("subcategories", [])}

    @property
    def sources_by_id(self) -> dict[str, dict[str, Any]]:
        return {x["id"]: x for x in self.config.get("sources", [])}

    @property
    def merchants_by_id(self) -> dict[str, dict[str, Any]]:
        return {x["id"]: x for x in self.merchants}

    @property
    def tags_by_id(self) -> set[str]:
        return {x["id"] for x in self.config.get("tags", [])}

    @property
    def locations_by_id(self) -> set[str]:
        return {x["id"] for x in self.config.get("locations", [])}

    @property
    def people_by_id(self) -> set[str]:
        return {x["id"] for x in self.config.get("people", [])}

    @property
    def reimb_subs_by_id(self) -> dict[str, dict[str, Any]]:
        return {x["id"]: x for x in self.config.get("reimbursementSubcategories", [])}


def resolve_data_dir(explicit: str | None = None) -> Path:
    raw = explicit or os.environ.get("EXPENSAUR_DATA_DIR") or "data"
    return Path(raw).expanduser().resolve()


def _read_json(path: Path, default: Any = None) -> Any:
    if not path.exists():
        return default
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
        f.write("\n")


def load_data_context(data_dir: Path) -> DataContext:
    config = _read_json(data_dir / "config.json")
    if not config:
        raise FileNotFoundError(f"Missing config.json in {data_dir}")

    merchants_file = _read_json(data_dir / "merchants.json", {"version": 1, "merchants": []})
    merchants = merchants_file.get("merchants", []) if isinstance(merchants_file, dict) else merchants_file

    rules = _read_json(
        data_dir / "reconcile-rules.json",
        {"version": 1, "defaultLocationId": "", "narrationRules": [], "transferHints": {}},
    )

    txns_by_month: dict[str, list[dict[str, Any]]] = {}
    txn_dir = data_dir / "transactions"
    if txn_dir.exists():
        for p in sorted(txn_dir.glob("*.json")):
            month = p.stem
            raw = _read_json(p, {"version": 1, "month": month, "transactions": []})
            rows = raw.get("transactions", []) if isinstance(raw, dict) else raw
            txns_by_month[month] = rows

    return DataContext(
        data_dir=data_dir,
        config=config,
        merchants=merchants,
        rules=rules,
        transactions_by_month=txns_by_month,
    )


def save_month_transactions(data_dir: Path, month: str, transactions: list[dict[str, Any]]) -> Path:
    sorted_txns = sorted(
        transactions,
        key=lambda t: (t.get("date", ""), t.get("createdAt", ""), t.get("id", "")),
    )
    path = data_dir / "transactions" / f"{month}.json"
    write_json(path, {"version": 1, "month": month, "transactions": sorted_txns})
    return path
