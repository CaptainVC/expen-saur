"""Offline unit tests for Gmail receipt parsing and strict query safety guards."""

from __future__ import annotations

import unittest

from reconcile.gmail_fetch import _build_query
from reconcile.gmail_parsers import html_to_text, parse_email_to_receipt, recommended_gmail_filter_query


class TestGmailHarvester(unittest.TestCase):
    def test_query_safety_guard_rejects_unrestricted_inbox(self) -> None:
        with self.assertRaises(ValueError):
            _build_query({"label": None, "dedicated_finance": False, "senders": []}, "2027-01")

        q_label = _build_query({"label": "hisab-kitab", "dedicated_finance": False}, "2027-01")
        self.assertIn("label:hisab-kitab", q_label)
        self.assertIn("after:2027/01/01", q_label)
        self.assertIn("before:2027/02/06", q_label)

        q_fin = _build_query({"label": None, "dedicated_finance": True}, "2026-12")
        self.assertIn("after:2026/12/01", q_fin)
        self.assertIn("before:2027/01/06", q_fin)

    def test_zomato_uber_amazon_myntra_and_hdfc_alert_parsing(self) -> None:
        # 1. Zomato HTML receipt
        z_text = html_to_text("<html><body><style>.x{}</style><p>Summary for your order from Sample Cafe</p><p>Order ID: 5512349876</p><p>Total Paid: ₹414.00</p></body></html>")
        r_zom = parse_email_to_receipt(
            message_id="m1",
            sender="noreply@zomato.com",
            subject="Your Zomato order summary",
            date_header="Thu, 17 Dec 2026 14:15:00 +0530",
            body_text=z_text,
            account_profile="primary",
        )
        self.assertIsNotNone(r_zom)
        assert r_zom is not None
        self.assertEqual(r_zom.vendor, "zomato")
        self.assertEqual(r_zom.amount, 414.0)
        self.assertEqual(r_zom.order_id, "5512349876")
        self.assertIn("Sample Cafe", r_zom.summary or "")
        self.assertFalse(r_zom.is_refund)

        # 2. Uber receipt with driver name
        r_uber = parse_email_to_receipt(
            message_id="m2",
            sender="noreply@uber.com",
            subject="Your Friday evening Uber Auto trip",
            date_header="Fri, 18 Dec 2026 20:00:00 +0000",  # 2026-12-19 01:30 IST
            body_text="Thanks for riding! You rode with ROHAN\nTotal fare: ₹559.94",
            account_profile="primary",
        )
        self.assertIsNotNone(r_uber)
        assert r_uber is not None
        self.assertEqual(r_uber.vendor, "uber")
        self.assertEqual(r_uber.date, "2026-12-19")
        self.assertEqual(r_uber.driver_name, "ROHAN")
        self.assertEqual(r_uber.amount, 559.94)

        # 3. Myntra return refund email
        r_myn = parse_email_to_receipt(
            message_id="m3",
            sender="updates@myntra.com",
            subject="Refund credited for your returned order",
            date_header="Wed, 16 Dec 2026 11:00:00 +0530",
            body_text="Order #1000000999999999 — Refund Credited: Rs. 540.00",
            account_profile="primary",
        )
        self.assertIsNotNone(r_myn)
        assert r_myn is not None
        self.assertEqual(r_myn.vendor, "myntra")
        self.assertTrue(r_myn.is_refund)
        self.assertEqual(r_myn.amount, 540.0)

        # 4. HDFC CC alert email (redacts long numbers in snippet)
        r_hdfc = parse_email_to_receipt(
            message_id="m4",
            sender="alerts@hdfcbank.net",
            subject="Alert: Update on your HDFC Bank Credit Card",
            date_header="Tue, 15 Dec 2026 18:22:00 +0530",
            body_text="Rs. 629.00 has been spent on your HDFC Bank Credit Card ending 9999 at DEMO MERCH on 15-12-2026. Ref 123456789012.",
            account_profile="finance",
        )
        self.assertIsNotNone(r_hdfc)
        assert r_hdfc is not None
        self.assertEqual(r_hdfc.vendor, "hdfc-alert")
        self.assertEqual(r_hdfc.amount, 629.0)
        self.assertNotIn("123456789012", r_hdfc.raw_snippet or "")

        # 5. OTP email must be ignored
        r_otp = parse_email_to_receipt(
            message_id="m5",
            sender="alerts@hdfcbank.net",
            subject="OTP for your transaction of Rs. 500",
            date_header="Tue, 15 Dec 2026 18:20:00 +0530",
            body_text="Your OTP is 123456 for Rs. 500",
            account_profile="finance",
        )
        self.assertIsNone(r_otp)

    def test_filter_query_includes_key_domains(self) -> None:
        q = recommended_gmail_filter_query()
        for dom in ("@zomato.com", "@uber.com", "@amazon.in", "@hdfcbank.net", "@indmoney.com", "@mobikwik.com"):
            self.assertIn(dom, q)


if __name__ == "__main__":
    unittest.main()
