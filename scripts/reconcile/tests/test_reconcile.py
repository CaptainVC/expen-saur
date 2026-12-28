"""Focused unit tests for the deterministic reconciliation CLI (synthetic data only)."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from reconcile.ai_boundary import resolve_none, write_staging_artifacts
from reconcile.commit import commit_stage
from reconcile.engine import build_staging_bundle
from reconcile.loader import load_data_context, write_json
from reconcile.models import RawEntry, Receipt, ReceiptItem
from reconcile.parsers import DropFolderResult, load_drop_folder
from reconcile.parsers.hdfc_cc import parse_hdfc_cc_csv
from reconcile.parsers.splitwise import parse_splitwise_files
from reconcile.validator import account_balances, validate_transactions


def _sample_config() -> dict:
    return {
        "version": 1,
        "currency": "INR",
        "types": [
            {"id": "expense", "name": "Expense", "kind": "expense"},
            {"id": "investment", "name": "Investment", "kind": "investment"},
            {"id": "transfer", "name": "Transfer", "kind": "transfer"},
            {"id": "income", "name": "Income", "kind": "income"},
        ],
        "categories": [
            {"id": "food", "typeId": "expense", "name": "Food"},
            {"id": "shopping", "typeId": "expense", "name": "Shopping"},
            {"id": "travel", "typeId": "expense", "name": "Travel"},
            {"id": "other", "typeId": "expense", "name": "Other"},
            {"id": "inter-account", "typeId": "transfer", "name": "Inter-account"},
            {"id": "app-wallet", "typeId": "transfer", "name": "App wallet"},
            {"id": "refund", "typeId": "transfer", "name": "Refund", "refund": True},
            {"id": "income-other", "typeId": "income", "name": "Other Income"},
        ],
        "subcategories": [
            {"id": "online-order", "categoryId": "food", "name": "Online Order"},
            {"id": "fruits", "categoryId": "food", "name": "Fruits"},
            {"id": "snacks", "categoryId": "food", "name": "Snacks"},
            {"id": "cab", "categoryId": "travel", "name": "Cab"},
            {"id": "others", "categoryId": "other", "name": "Others"},
            {"id": "cashback-rewards", "categoryId": "income-other", "name": "Cashback"},
        ],
        "sources": [
            {"id": "hdfc", "name": "HDFC Bank", "kind": "bank", "openingBalance": 10000, "openingBalanceDate": "2027-01-01"},
            {"id": "sbi", "name": "SBI Bank", "kind": "bank", "openingBalance": 5000, "openingBalanceDate": "2027-01-01"},
            {"id": "mobikwik", "name": "MobiKwik", "kind": "wallet", "openingBalance": 1000, "openingBalanceDate": "2027-01-01"},
            {"id": "cc", "name": "HDFC CC", "kind": "credit_card", "openingBalance": 0, "openingBalanceDate": "2027-01-01"},
            {"id": "splitwise", "name": "Splitwise", "kind": "app_wallet", "openingBalance": 0, "openingBalanceDate": "2027-01-01"},
        ],
        "tags": [{"id": "online", "name": "Online"}],
        "locations": [{"id": "blr", "name": "Bengaluru"}],
        "people": [{"id": "friend-a", "name": "Friend A"}],
    }


def _sample_merchants() -> dict:
    return {
        "version": 1,
        "merchants": [
            {"id": "zomato", "name": "Zomato", "aliases": ["Zomato Limited"], "categoryId": "food", "subcategoryId": "online-order"},
            {"id": "blinkit", "name": "Blinkit", "aliases": ["Blink Commerce"], "categoryId": "food", "subcategoryId": "snacks"},
            {"id": "uber", "name": "Uber", "aliases": ["Uber India"], "categoryId": "travel", "subcategoryId": "cab"},
        ],
    }


class TestReconcileCLI(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.data_dir = self.root / "data"
        self.drop_dir = self.root / "drop"
        self.stage_dir = self.root / "stage"
        (self.data_dir / "transactions").mkdir(parents=True)
        self.drop_dir.mkdir(parents=True)
        write_json(self.data_dir / "config.json", _sample_config())
        write_json(self.data_dir / "merchants.json", _sample_merchants())

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_hdfc_cc_tilde_pipe_csv_parser(self) -> None:
        csv_path = self.drop_dir / "cc.csv"
        csv_path.write_text(
            "\n".join(
                [
                    "Account Summary",
                    "Opening Bal~|~-~|~Payment / Credit~|~+~|~Purchases / Debits~|~+~|~Finance Charges~|~=~|~Total Dues",
                    "1,000.00~|~-~|~1,000.00~|~+~|~640.50~|~+~|~0.00~|~=~|~640.50",
                    "",
                    "Transaction type~|~Primary / Addon Customer Name~|~DATE~|~Description~|~AMT~|~Debit /Credit~|~Base NeuCoins*~|~",
                    "Domestic~|~TEST USER~|~05/01/2027 12:30:00~|~Zomato Limited~|~440.50~|~~|~5~|~",
                    "Domestic~|~TEST USER~|~06/01/2027 00:00:00~|~CREDIT CARD PAYMENT~|~1,000.00~|~Cr~|~~|~",
                    "Domestic~|~TEST USER~|~07/01/2027 18:10:00~|~Blink Commerce~|~200.00~|~~|~2~|~",
                    "Opening NeuCoins with Bank~|~10~|~",
                ]
            ),
            encoding="utf-8",
        )
        entries, summary = parse_hdfc_cc_csv(csv_path, "cc")
        self.assertEqual(len(entries), 3)
        self.assertEqual(entries[0].direction, "debit")
        self.assertEqual(entries[0].amount, 440.50)
        self.assertEqual(entries[1].direction, "credit")
        self.assertEqual(entries[1].amount, 1000.00)
        self.assertEqual(summary.closing_balance, -640.50)
        self.assertEqual(summary.total_debits, 640.50)

    def test_splitwise_skips_deleted_and_rebalance_pairs(self) -> None:
        sw_path = self.drop_dir / "splitwise.json"
        write_json(
            sw_path,
            {
                "main_data": {
                    "user": {"id": 1},
                    "groups": [{"id": 10, "name": "Trip"}],
                    "friends": [{"id": 2, "first_name": "Alex", "balance": [{"currency_code": "INR", "amount": "-250.00"}]}],
                },
                "expenses": [
                    {
                        "id": 100,
                        "date": "2027-01-10T20:00:00Z",  # 2027-01-11 01:30 IST
                        "description": "Dinner",
                        "cost": "500.00",
                        "payment": False,
                        "deleted_at": None,
                        "users": [{"user_id": 1, "paid_share": "0.00", "owed_share": "250.00", "net_balance": "-250.00"}],
                    },
                    {
                        "id": 101,
                        "date": "2027-01-11T10:00:00Z",
                        "description": "Settle all balances",
                        "cost": "100.00",
                        "payment": True,
                        "deleted_at": None,
                        "users": [{"user_id": 1, "paid_share": "100.00", "owed_share": "0.00", "net_balance": "100.00"}],
                    },
                    {
                        "id": 102,
                        "date": "2027-01-11T10:00:00Z",
                        "description": "Settle all balances",
                        "cost": "100.00",
                        "payment": True,
                        "deleted_at": None,
                        "users": [{"user_id": 1, "paid_share": "0.00", "owed_share": "100.00", "net_balance": "-100.00"}],
                    },
                    {
                        "id": 103,
                        "date": "2027-01-12T10:00:00Z",
                        "description": "Deleted entry",
                        "cost": "999.00",
                        "payment": False,
                        "deleted_at": "2027-01-12T11:00:00Z",
                        "users": [{"user_id": 1, "paid_share": "0.00", "owed_share": "999.00", "net_balance": "-999.00"}],
                    },
                ],
            },
        )
        entries, summary = parse_splitwise_files([sw_path], "splitwise", target_month="2027-01")
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0].date, "2027-01-11")  # IST conversion
        self.assertEqual(entries[0].amount, 250.0)
        self.assertEqual(summary.closing_balance, -250.0)

    def test_transfer_pairing_dedupe_and_ai_none_vs_resolved_commit(self) -> None:
        # Existing ledger has:
        #  - a split Blinkit order (120 + 80 = 200) on 2027-01-05
        #  - a rounded Zomato entry (259 instead of 259.19) on 2027-01-06
        write_json(
            self.data_dir / "transactions" / "2027-01.json",
            {
                "version": 1,
                "month": "2027-01",
                "transactions": [
                    {
                        "id": "existing-bl-1",
                        "date": "2027-01-05",
                        "amount": 120.0,
                        "typeId": "expense",
                        "categoryId": "food",
                        "subcategoryId": "fruits",
                        "sourceId": "mobikwik",
                        "merchantId": "blinkit",
                        "description": "Apples",
                        "createdAt": "2027-01-05T10:00:00Z",
                        "updatedAt": "2027-01-05T10:00:00Z",
                    },
                    {
                        "id": "existing-bl-2",
                        "date": "2027-01-05",
                        "amount": 80.0,
                        "typeId": "expense",
                        "categoryId": "food",
                        "subcategoryId": "snacks",
                        "sourceId": "mobikwik",
                        "merchantId": "blinkit",
                        "description": "Chips",
                        "createdAt": "2027-01-05T10:00:00Z",
                        "updatedAt": "2027-01-05T10:00:00Z",
                    },
                    {
                        "id": "existing-zom-1",
                        "date": "2027-01-06",
                        "amount": 259.0,
                        "typeId": "expense",
                        "categoryId": "food",
                        "subcategoryId": "online-order",
                        "sourceId": "cc",
                        "merchantId": "zomato",
                        "description": "Zomato order",
                        "createdAt": "2027-01-06T10:00:00Z",
                        "updatedAt": "2027-01-06T10:00:00Z",
                    },
                ],
            },
        )
        ctx = load_data_context(self.data_dir)
        drop = DropFolderResult(
            entries=[
                # Paired transfer HDFC -> SBI ₹2,000
                RawEntry("e1", "hdfc", "2027-01-04", 2000.0, "debit", "IMPS TO SBI SELF", "hdfc.xls", "hdfc_bank"),
                RawEntry("e2", "sbi", "2027-01-04", 2000.0, "credit", "DEP TFR IMPS FROM HDFC", "sbi.xlsx", "sbi_bank"),
                # Already present as split 120 + 80 = 200
                RawEntry("e3", "mobikwik", "2027-01-05", 200.0, "debit", "Paid to Blinkit", "mk.pdf", "mobikwik_pdf"),
                # True-up rounded 259 -> 259.19
                RawEntry("e4", "cc", "2027-01-06", 259.19, "debit", "Zomato Limited", "cc.csv", "hdfc_cc_csv"),
                # Micro-cashbacks consolidated (0.40 + 0.60 = 1.00)
                RawEntry("e5", "mobikwik", "2027-01-07", 0.40, "credit", "UPI cashback received", "mk.pdf", "mobikwik_pdf"),
                RawEntry("e6", "mobikwik", "2027-01-08", 0.60, "credit", "Pocket UPI cashback received", "mk.pdf", "mobikwik_pdf"),
                # Uber driver UPI matched via receipt
                RawEntry("e7", "mobikwik", "2027-01-09", 84.0, "debit", "Paid to Rohan Sharma", "mk.pdf", "mobikwik_pdf"),
                # Unclassified UPI -> lands in issues[] -> Review tab under --ai=none
                RawEntry("e8", "mobikwik", "2027-01-10", 60.0, "debit", "Paid to Mystery Corner", "mk.pdf", "mobikwik_pdf"),
            ],
            receipts=[
                Receipt(
                    receipt_id="r1",
                    vendor="uber",
                    date="2027-01-09",
                    amount=83.51,
                    driver_name="ROHAN",
                    summary="Uber Auto: Office to Home",
                    origin="gmail",
                )
            ],
        )

        bundle = build_staging_bundle("2027-01", ctx, drop, drop_dir=self.drop_dir)
        self.assertEqual(bundle.already_present_count, 2)  # split blinkit + true-up zomato
        self.assertEqual(len(bundle.true_ups), 1)
        self.assertEqual(bundle.true_ups[0]["new_amount"], 259.19)
        self.assertEqual(len(bundle.auto_ready), 3)  # transfer + consolidated cashback + Uber receipt match
        self.assertEqual(len(bundle.issues), 1)
        self.assertEqual(bundle.issues[0].entry.narration, "Paid to Mystery Corner")

        # Run --ai=none resolver + commit
        write_staging_artifacts(bundle, self.stage_dir)
        write_json(self.stage_dir / "resolutions.json", resolve_none(bundle))
        report = commit_stage(self.data_dir, self.stage_dir)
        self.assertEqual(report.validation_errors, [])
        self.assertEqual(report.added_auto, 3)
        self.assertEqual(report.added_review, 1)
        self.assertEqual(report.true_ups_applied, 1)

        # Reload and verify balances & needsReview flag
        ctx2 = load_data_context(self.data_dir)
        self.assertEqual(validate_transactions(ctx2), [])
        bals = {b.source_id: b.balance for b in account_balances(ctx2)}
        self.assertEqual(bals["hdfc"], 8000.0)
        self.assertEqual(bals["sbi"], 7000.0)
        self.assertEqual(bals["mobikwik"], round(1000.0 - 200.0 + 1.0 - 84.0 - 60.0, 2))
        self.assertEqual(bals["cc"], -259.19)

        flagged = [t for t in ctx2.transactions_by_month["2027-01"] if t.get("needsReview")]
        self.assertEqual(len(flagged), 1)
        self.assertIn("Mystery Corner", flagged[0]["reviewReason"])

    def test_copilot_resolutions_and_learned_rules(self) -> None:
        ctx = load_data_context(self.data_dir)
        drop = DropFolderResult(
            entries=[
                RawEntry("e10", "cc", "2027-01-12", 300.0, "debit", "Blink Commerce", "cc.csv", "hdfc_cc_csv"),
                RawEntry("e11", "mobikwik", "2027-01-13", 150.0, "debit", "Paid to Local Cafe", "mk.pdf", "mobikwik_pdf"),
            ],
            receipts=[
                Receipt(
                    receipt_id="r10",
                    vendor="blinkit",
                    date="2027-01-12",
                    amount=300.0,
                    order_id="BL123",
                    items=[ReceiptItem("Apples", 180.0), ReceiptItem("Chips", 120.0)],
                )
            ],
        )
        bundle = build_staging_bundle("2027-01", ctx, drop)
        self.assertEqual(len(bundle.issues), 2)
        self.assertEqual(bundle.active_portals, ["blinkit"])
        write_staging_artifacts(bundle, self.stage_dir)

        # Simulate Copilot resolving issue 1 into a 2-way split + learning a rule, while leaving issue 2 untouched (must auto-fallback to Review!)
        write_json(
            self.stage_dir / "resolutions.json",
            {
                "version": 1,
                "month": "2027-01",
                "resolver": "copilot",
                "resolutions": [
                    {
                        "issue_id": bundle.issues[0].issue_id,
                        "action": "replace",
                        "transactions": [
                            {"id": "sp-1", "date": "2027-01-12", "amount": 180.0, "typeId": "expense", "categoryId": "food", "subcategoryId": "fruits", "sourceId": "cc", "merchantId": "blinkit", "description": "Apples"},
                            {"id": "sp-2", "date": "2027-01-12", "amount": 120.0, "typeId": "expense", "categoryId": "food", "subcategoryId": "snacks", "sourceId": "cc", "merchantId": "blinkit", "description": "Chips"},
                        ],
                        "learned_rule": {
                            "pattern": "Local Cafe",
                            "typeId": "expense",
                            "categoryId": "food",
                            "subcategoryId": "online-order",
                            "description": "Local Cafe",
                        },
                    }
                ],
            },
        )
        report = commit_stage(self.data_dir, self.stage_dir)
        self.assertEqual(report.validation_errors, [])
        self.assertEqual(report.added_resolved, 2)
        self.assertEqual(report.added_review, 1)  # issue 2 fell back safely to Review!
        self.assertEqual(report.learned_rules_added, 1)

        # Verify learned rule persisted to private data/reconcile-rules.json
        rules = json.loads((self.data_dir / "reconcile-rules.json").read_text(encoding="utf-8"))
        self.assertEqual(len(rules["narrationRules"]), 1)
        self.assertEqual(rules["narrationRules"][0]["pattern"], "Local Cafe")


if __name__ == "__main__":
    unittest.main()
