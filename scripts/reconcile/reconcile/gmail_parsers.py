"""Pure, offline-testable parsers converting finance/receipt emails into Receipt objects."""

from __future__ import annotations

import hashlib
import re
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from typing import Any

from reconcile.models import Receipt, ReceiptItem

IST = timezone(timedelta(hours=5, minutes=30))

# Recommended sender domains for updating the user's Gmail filter (e.g. label:hisab-kitab)
FINANCE_SENDER_DOMAINS: tuple[str, ...] = (
    "zomato.com",
    "swiggy.in",
    "uber.com",
    "amazon.in",
    "myntra.com",
    "nykaa.com",
    "nykaafashion.com",
    "thesouledstore.com",
    "powerlook.in",
    "district.in",
    "bisleri.com",
    "blinkit.com",
    "zeptonow.com",
    "zepto.com",
    "flipkart.com",
    "indmoney.com",
    "groww.in",
    "hdfcbank.net",
    "hdfcbank.com",
    "sbi.co.in",
    "mobikwik.com",
    "redbus.in",
    "cleartrip.com",
    "pvrcinemas.com",
    "woohoo.in",
    "airtel.in",
    "splitwise.com",
)


def recommended_gmail_filter_query() -> str:
    """Return a copy-pasteable Gmail Filter `From` expression covering all tracked vendors & banks."""
    return " OR ".join(f"@{d}" for d in FINANCE_SENDER_DOMAINS)


class _TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._skip = False
        self._parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() in {"script", "style", "head"}:
            self._skip = True
        elif tag.lower() in {"br", "p", "div", "tr", "li", "td", "h1", "h2", "h3"}:
            self._parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in {"script", "style", "head"}:
            self._skip = False

    def handle_data(self, data: str) -> None:
        if not self._skip:
            self._parts.append(data)

    def get_text(self) -> str:
        raw = "".join(self._parts)
        lines = [re.sub(r"\s+", " ", ln).strip() for ln in raw.splitlines()]
        return "\n".join(ln for ln in lines if ln)


def html_to_text(html: str) -> str:
    p = _TextExtractor()
    p.feed(html or "")
    return p.get_text()


def _header_date_to_ist_ymd(date_hdr: str) -> str:
    try:
        dt = parsedate_to_datetime(date_hdr)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(IST).strftime("%Y-%m-%d")
    except Exception:
        return datetime.now(IST).strftime("%Y-%m-%d")


_VENDOR_DOMAIN_MAP: list[tuple[str, str]] = [
    ("nykaafashion.com", "nykaa-fashion"),
    ("nykaa.com", "nykaa"),
    ("zomato.com", "zomato"),
    ("swiggy.in", "swiggy"),
    ("uber.com", "uber"),
    ("amazon.in", "amazon"),
    ("myntra.com", "myntra"),
    ("thesouledstore.com", "the-souled-store"),
    ("powerlook.in", "powerlook"),
    ("district.in", "district"),
    ("bisleri.com", "bisleri"),
    ("blinkit.com", "blinkit"),
    ("zepto.com", "zepto"),
    ("zeptonow.com", "zepto"),
    ("flipkart.com", "flipkart"),
    ("indmoney.com", "indmoney"),
    ("groww.in", "groww"),
    ("redbus.in", "redbus"),
    ("cleartrip.com", "cleartrip"),
    ("pvrcinemas.com", "pvr-inox"),
    ("woohoo.in", "woohoo"),
    ("airtel.in", "airtel"),
    ("hdfcbank.net", "hdfc-alert"),
    ("hdfcbank.com", "hdfc-alert"),
    ("sbi.co.in", "sbi-alert"),
    ("mobikwik.com", "mobikwik-alert"),
]

_REFUND_RE = re.compile(r"\b(refund\s+(?:initiated|credited|processed|complete)|returned|order\s+cancelled|full\s+refund)\b", re.I)
_INR_RE = re.compile(r"(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)", re.I)
_TOTAL_INR_RE = re.compile(
    r"(?:grand\s+total|total\s+(?:paid|amount|bill|fare|cost|order\s+value)|amount\s+paid|order\s+total|refund\s+(?:amount|total|credited)|you\s+paid|spent)\s*[:\-]?\s*(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)",
    re.I,
)
_ORDER_ID_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"\b(40\d-\d{7}-\d{7})\b"),  # Amazon.in
    re.compile(r"\b(NYK-\d{6,}-\d{5,})\b", re.I),  # Nykaa
    re.compile(r"\b(BS-[A-Z0-9\-]{6,})\b", re.I),  # Bisleri
    re.compile(r"\b(OD\d{14,})\b"),  # Flipkart
    re.compile(r"(?:order\s*(?:id|no\.?|number|#)|booking\s*(?:id|#))\s*[:#\-]?\s*([A-Z0-9\-]{5,28})", re.I),
]
_UBER_DRIVER_RE = re.compile(r"(?:you\s+rode\s+with|trip\s+with|driver\s*:)\s*([A-Za-z][A-Za-z .]{1,35})", re.I)
_ZOMATO_RES_RE = re.compile(r"(?:order\s+from|delivered\s+from|summary\s+for\s+your\s+order\s+from)\s+([^\n|•]{2,60})", re.I)
_HDFC_ALERT_RE = re.compile(
    r"(?:Rs\.?|INR|₹)\s*([\d,]+(?:\.\d{1,2})?)\s+(?:has\s+been\s+)?(?:spent|debited|used)\s+on\s+(?:your\s+)?HDFC\s+Bank.*?at\s+([^\n.]{2,60})",
    re.I,
)


def detect_vendor(sender: str, subject: str) -> str | None:
    low_from = (sender or "").lower()
    low_subj = (subject or "").lower()
    for dom, vendor in _VENDOR_DOMAIN_MAP:
        if dom in low_from:
            return vendor
    # Fallback on subject keywords for forwarded mails
    for _, vendor in _VENDOR_DOMAIN_MAP:
        token = vendor.replace("-", " ")
        if token in low_subj and vendor not in {"hdfc-alert", "sbi-alert", "mobikwik-alert"}:
            return vendor
    return None


def _extract_amount(subject: str, text: str) -> float | None:
    for hay in (subject, text):
        m = _TOTAL_INR_RE.search(hay)
        if m:
            val = round(float(m.group(1).replace(",", "")), 2)
            if val > 0:
                return val
    # Fallback: first INR figure in subject, else largest sensible figure in first 2500 chars
    m_sub = _INR_RE.search(subject)
    if m_sub:
        val = round(float(m_sub.group(1).replace(",", "")), 2)
        if val > 0:
            return val
    vals = [round(float(m.group(1).replace(",", "")), 2) for m in _INR_RE.finditer(text[:2500])]
    vals = [v for v in vals if 0 < v < 10_000_000]
    return vals[-1] if vals else None


def _extract_order_id(subject: str, text: str) -> str | None:
    combined = f"{subject}\n{text[:2500]}"
    for pat in _ORDER_ID_PATTERNS:
        m = pat.search(combined)
        if m:
            cand = m.group(1).strip().rstrip(".")
            if len(cand) >= 5:
                return cand
    return None


def parse_email_to_receipt(
    *,
    message_id: str,
    sender: str,
    subject: str,
    date_header: str,
    body_text: str,
    account_profile: str = "gmail",
) -> Receipt | None:
    """Convert one allowlisted email into a sanitized Receipt, or None if not a transactional email."""
    vendor = detect_vendor(sender, subject)
    if not vendor:
        return None

    # Ignore pure marketing / OTP / login emails with no rupee amount
    if re.search(r"\b(otp|one time password|verification code|sign[- ]?in alert|password reset)\b", subject, re.I):
        return None

    date = _header_date_to_ist_ymd(date_header)
    is_refund = bool(_REFUND_RE.search(f"{subject}\n{body_text[:600]}"))
    order_id = _extract_order_id(subject, body_text)
    driver_name: str | None = None
    summary: str | None = None
    amount: float | None = None

    if vendor == "hdfc-alert":
        m_ha = _HDFC_ALERT_RE.search(body_text[:1500])
        if not m_ha:
            return None
        amount = round(float(m_ha.group(1).replace(",", "")), 2)
        summary = f"HDFC CC Alert: {re.sub(r'\\s+', ' ', m_ha.group(2)).strip()}"
    else:
        amount = _extract_amount(subject, body_text)

    if amount is None or amount <= 0:
        return None

    if vendor == "uber":
        m_drv = _UBER_DRIVER_RE.search(body_text[:2000])
        if m_drv:
            driver_name = m_drv.group(1).strip().split("\n")[0].strip()
        ride_kind = "Uber Auto" if re.search(r"\buber\s*auto\b|\bauto\b", f"{subject}\n{body_text[:1000]}", re.I) else "Uber Trip"
        summary = f"{ride_kind} (driver: {driver_name})" if driver_name else ride_kind
    elif vendor in {"zomato", "swiggy"}:
        m_res = _ZOMATO_RES_RE.search(f"{subject}\n{body_text[:1200]}")
        if m_res:
            summary = f"{vendor.title()} — {m_res.group(1).strip()}"
        else:
            summary = subject[:90].strip()
    elif not summary:
        summary = re.sub(r"\s+", " ", subject).strip()[:100]

    # Compact sanitized snippet (no full raw email dumped; redact long numeric sequences like card/acct numbers)
    snippet_raw = re.sub(r"\s+", " ", body_text[:350]).strip()
    snippet = re.sub(r"\b\d{8,}\b", "<REDACTED>", snippet_raw)[:280]

    rid = f"gm-{hashlib.sha1(f'{account_profile}|{message_id}'.encode()).hexdigest()[:12]}"
    return Receipt(
        receipt_id=rid,
        vendor=vendor,
        date=date,
        amount=amount,
        order_id=order_id,
        summary=summary,
        driver_name=driver_name,
        is_refund=is_refund,
        items=[],
        raw_snippet=snippet,
        origin=f"gmail:{account_profile}",
    )
