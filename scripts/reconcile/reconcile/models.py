"""Typed data structures for the 5-stage reconciliation pipeline."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any, Literal

Direction = Literal["debit", "credit"]


@dataclass
class RawEntry:
    """Single normalized line parsed from a bank, credit card, wallet, or Splitwise export."""

    entry_id: str
    source_id: str
    date: str  # YYYY-MM-DD
    amount: float  # always positive, rounded to 2 decimals
    direction: Direction
    narration: str
    origin_file: str
    origin_parser: str
    running_balance: float | None = None
    ref_no: str | None = None
    meta: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> "RawEntry":
        return cls(**d)


@dataclass
class StatementSummary:
    """Optional closing balance / summary totals reported directly by a statement file."""

    source_id: str
    origin_file: str
    origin_parser: str
    closing_balance: float | None = None
    opening_balance: float | None = None
    total_debits: float | None = None
    total_credits: float | None = None
    row_count: int = 0
    period_start: str | None = None
    period_end: str | None = None
    notes: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class ReceiptItem:
    title: str
    amount: float
    qty: int = 1
    unit: str | None = None
    returned: bool = False

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class Receipt:
    """Structured order or trip receipt extracted from Gmail API or a portal JSON export."""

    receipt_id: str
    vendor: str  # e.g. zomato, swiggy, uber, amazon, blinkit, myntra, nykaa-fashion, etc.
    date: str  # YYYY-MM-DD
    amount: float
    order_id: str | None = None
    summary: str | None = None
    driver_name: str | None = None
    location_hint: str | None = None
    payment_hint: str | None = None
    is_refund: bool = False
    items: list[ReceiptItem] = field(default_factory=list)
    raw_snippet: str | None = None
    origin: str = "unknown"

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        return d

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> "Receipt":
        items = [ReceiptItem(**i) if isinstance(i, dict) else i for i in d.get("items", [])]
        copy = {**d, "items": items}
        return cls(**copy)


@dataclass
class StagedIssue:
    """An entry that deterministic rules could not resolve with high confidence."""

    issue_id: str
    kind: Literal[
        "unclassified",
        "multi_item_split",
        "ambiguous_transfer",
        "missing_receipt",
        "existing_mismatch",
        "splitwise_split",
    ]
    reason: str
    entry: RawEntry
    fallback_transaction: dict[str, Any]
    matched_receipts: list[Receipt] = field(default_factory=list)
    similar_history: list[dict[str, Any]] = field(default_factory=list)
    portal_hint: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "issue_id": self.issue_id,
            "kind": self.kind,
            "reason": self.reason,
            "entry": self.entry.to_dict(),
            "fallback_transaction": self.fallback_transaction,
            "matched_receipts": [r.to_dict() for r in self.matched_receipts],
            "similar_history": self.similar_history,
            "portal_hint": self.portal_hint,
        }


@dataclass
class StagingBundle:
    """Contract between Stage 3 (Deterministic Rules) and Stage 4 (Optional AI Resolver)."""

    version: int
    month: str
    created_at: str
    data_dir: str
    drop_dir: str | None
    files_parsed: list[dict[str, Any]]
    statement_summaries: list[StatementSummary]
    already_present_count: int
    true_ups: list[dict[str, Any]]  # existing txn amount/note refinements
    auto_ready: list[dict[str, Any]]  # valid Transaction dicts ready to commit
    issues: list[StagedIssue]
    active_portals: list[str]  # portals with unmatched/unsplit activity this month
    hisab_notes: list[dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "version": self.version,
            "month": self.month,
            "created_at": self.created_at,
            "data_dir": self.data_dir,
            "drop_dir": self.drop_dir,
            "files_parsed": self.files_parsed,
            "statement_summaries": [s.to_dict() for s in self.statement_summaries],
            "already_present_count": self.already_present_count,
            "true_ups": self.true_ups,
            "auto_ready": self.auto_ready,
            "issues": [i.to_dict() for i in self.issues],
            "active_portals": self.active_portals,
            "hisab_notes": self.hisab_notes,
        }


@dataclass
class ResolutionItem:
    """Output produced by Stage 4 (AI or --ai=none fallback) for a single StagedIssue."""

    issue_id: str
    action: Literal["replace", "skip", "review"]
    transactions: list[dict[str, Any]] = field(default_factory=list)
    review_reason: str | None = None
    learned_rule: dict[str, Any] | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)
