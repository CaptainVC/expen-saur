"""Multi-account, strictly read-only Gmail API harvester for Expen-saur.

Security & Privacy Design:
- Uses ONLY `https://www.googleapis.com/auth/gmail.readonly` (cannot send, delete, or modify mail).
- All OAuth credentials & tokens live outside git in `~/.config/expen-saur/` (mode 0600).
- Refuses unfiltered inbox queries: every configured account must specify either:
    * `label`: a Gmail label populated by a Gmail filter (e.g. `hisab-kitab`), OR
    * `dedicated_finance: true`: a dedicated Gmail account used solely for finance/bank mail, OR
    * `senders`: an explicit list of allowed sender domains.
- Never writes raw personal emails to disk; outputs only sanitized structured `Receipt` records
  into `<drop_dir>/gmail-receipts.json` and statement attachments (.pdf/.csv/.xls/.xlsx) into `<drop_dir>/`.
"""

from __future__ import annotations

import base64
import calendar
import json
import os
import re
from pathlib import Path
from typing import Any

from reconcile.gmail_parsers import (
    FINANCE_SENDER_DOMAINS,
    html_to_text,
    parse_email_to_receipt,
    recommended_gmail_filter_query,
)
from reconcile.loader import write_json
from reconcile.models import Receipt

SCOPES = ["https://www.googleapis.com/auth/gmail.readonly"]
CONFIG_DIR = Path.home() / ".config" / "expen-saur"
CLIENT_SECRET_PATH = CONFIG_DIR / "client_secret.json"
ACCOUNTS_CONFIG_PATH = CONFIG_DIR / "gmail-accounts.json"

_STATEMENT_EXTS = {".pdf", ".csv", ".xls", ".xlsx"}
_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._\-]+")


def _require_google_libs() -> tuple[Any, Any, Any, Any]:
    try:
        from google.auth.transport.requests import Request
        from google.oauth2.credentials import Credentials
        from google_auth_oauthlib.flow import InstalledAppFlow
        from googleapiclient.discovery import build
    except ImportError as exc:
        raise RuntimeError(
            "Gmail API dependencies are not installed. Run:\n"
            "  uv sync --project scripts/reconcile --extra gmail"
        ) from exc
    return Request, Credentials, InstalledAppFlow, build


def _chmod_private(path: Path) -> None:
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def _token_path(profile: str) -> Path:
    safe = _SAFE_NAME_RE.sub("_", profile.strip())
    return CONFIG_DIR / f"token-{safe}.json"


def load_accounts_config() -> dict[str, Any]:
    if not ACCOUNTS_CONFIG_PATH.exists():
        return {"version": 1, "accounts": {}}
    return json.loads(ACCOUNTS_CONFIG_PATH.read_text(encoding="utf-8"))


def save_accounts_config(doc: dict[str, Any]) -> None:
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    write_json(ACCOUNTS_CONFIG_PATH, doc)
    _chmod_private(ACCOUNTS_CONFIG_PATH)


def _get_service(profile: str, *, allow_interactive: bool = False, no_browser: bool = False) -> Any:
    Request, Credentials, InstalledAppFlow, build = _require_google_libs()
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    tpath = _token_path(profile)
    creds = None

    if tpath.exists():
        creds = Credentials.from_authorized_user_file(str(tpath), SCOPES)

    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(Request())
        else:
            if not allow_interactive:
                raise RuntimeError(
                    f"No valid Gmail token for profile '{profile}'. Authorize first with:\n"
                    f"  npm run reconcile -- gmail auth {profile} --label hisab-kitab"
                )
            if not CLIENT_SECRET_PATH.exists():
                raise FileNotFoundError(
                    f"Missing OAuth client file at {CLIENT_SECRET_PATH}.\n"
                    "Create a free Google Cloud Desktop OAuth Client (Gmail API enabled) and save the downloaded JSON there."
                )
            flow = InstalledAppFlow.from_client_secrets_file(str(CLIENT_SECRET_PATH), SCOPES)
            creds = flow.run_local_server(port=0, open_browser=not no_browser)
        tpath.write_text(creds.to_json(), encoding="utf-8")
        _chmod_private(tpath)

    return build("gmail", "v1", credentials=creds, cache_discovery=False)


def list_labels(profile: str) -> list[dict[str, str]]:
    svc = _get_service(profile, allow_interactive=False)
    resp = svc.users().labels().list(userId="me").execute()
    labels = resp.get("labels", [])
    return sorted(
        [{"id": lb["id"], "name": lb["name"], "type": lb.get("type", "")} for lb in labels],
        key=lambda x: x["name"].lower(),
    )


def authorize_profile(
    profile: str,
    *,
    label: str | None = None,
    dedicated_finance: bool = False,
    senders: list[str] | None = None,
    no_browser: bool = False,
) -> dict[str, Any]:
    if not label and not dedicated_finance and not senders:
        raise ValueError(
            "Refusing unfiltered Gmail profile. Specify --label <name> (e.g. hisab-kitab), "
            "--dedicated-finance (for a finance-only Gmail), or --senders."
        )
    svc = _get_service(profile, allow_interactive=True, no_browser=no_browser)
    prof = svc.users().getProfile(userId="me").execute()
    email_addr = prof.get("emailAddress", "")

    matched_label_name = label
    matching_suggestions: list[str] = []
    if label:
        labels = svc.users().labels().list(userId="me").execute().get("labels", [])
        exact = next((lb["name"] for lb in labels if lb["name"].lower() == label.lower()), None)
        if exact:
            matched_label_name = exact
        else:
            norm_target = re.sub(r"[^a-z0-9]", "", label.lower())
            fuzzy = next((lb["name"] for lb in labels if re.sub(r"[^a-z0-9]", "", lb["name"].lower()) == norm_target), None)
            if fuzzy:
                matched_label_name = fuzzy
            else:
                matching_suggestions = [lb["name"] for lb in labels if lb.get("type") == "user"]

    doc = load_accounts_config()
    doc.setdefault("accounts", {})[profile] = {
        "email": email_addr,
        "label": matched_label_name,
        "dedicated_finance": bool(dedicated_finance),
        "senders": senders or [],
        "save_attachments": True,
    }
    save_accounts_config(doc)
    return {
        "profile": profile,
        "email": email_addr,
        "label": matched_label_name,
        "dedicated_finance": bool(dedicated_finance),
        "user_labels_if_unmatched": matching_suggestions,
    }


def _month_date_bounds(month: str) -> tuple[str, str]:
    y, m = int(month[:4]), int(month[5:7])
    after = f"{y:04d}/{m:02d}/01"
    # +6 days into next month to capture end-of-month statements & delayed refund emails
    next_y, next_m = (y + 1, 1) if m == 12 else (y, m + 1)
    last_day = min(6, calendar.monthrange(next_y, next_m)[1])
    before = f"{next_y:04d}/{next_m:02d}/{last_day:02d}"
    return after, before


def _build_query(cfg: dict[str, Any], month: str) -> str:
    after, before = _month_date_bounds(month)
    parts = [f"after:{after}", f"before:{before}"]

    label = cfg.get("label")
    dedicated = bool(cfg.get("dedicated_finance"))
    senders = cfg.get("senders") or []

    if not label and not dedicated and not senders:
        raise ValueError(
            "Safety guard: Gmail profile has neither 'label', 'dedicated_finance: true', nor 'senders'. "
            "Refusing to scan an unrestricted inbox."
        )
    if label:
        quoted = f'"{label}"' if " " in label else label
        parts.append(f"label:{quoted}")
    if senders:
        sender_expr = " OR ".join(f"from:{s}" for s in senders)
        parts.append(f"({sender_expr})")
    elif not label and dedicated:
        # Even on a dedicated finance mailbox, optionally prioritize finance domains or fetch all non-spam mail
        pass
    return " ".join(parts)


def _extract_body_and_attachments(payload: dict[str, Any]) -> tuple[str, list[dict[str, str]]]:
    plain_chunks: list[str] = []
    html_chunks: list[str] = []
    attachments: list[dict[str, str]] = []

    def walk(part: dict[str, Any]) -> None:
        mime = (part.get("mimeType") or "").lower()
        filename = (part.get("filename") or "").strip()
        body = part.get("body") or {}
        if filename and body.get("attachmentId"):
            ext = Path(filename).suffix.lower()
            if ext in _STATEMENT_EXTS:
                attachments.append({"filename": filename, "attachmentId": body["attachmentId"]})
        elif body.get("data"):
            raw = base64.urlsafe_b64decode(body["data"]).decode("utf-8", errors="replace")
            if mime == "text/plain":
                plain_chunks.append(raw)
            elif mime == "text/html":
                html_chunks.append(raw)
        for child in part.get("parts") or []:
            walk(child)

    walk(payload)
    if plain_chunks:
        text = "\n".join(plain_chunks)
        if html_chunks and len(text.strip()) < 80:
            text = html_to_text("\n".join(html_chunks))
    elif html_chunks:
        text = html_to_text("\n".join(html_chunks))
    else:
        text = ""
    return text, attachments


def fetch_month_gmail(
    month: str,
    drop_dir: Path,
    *,
    profile: str | None = None,
    max_messages_per_account: int = 250,
) -> dict[str, Any]:
    """Fetch structured receipts & statement attachments from configured Gmail profile(s) into drop_dir."""
    doc = load_accounts_config()
    accounts: dict[str, Any] = doc.get("accounts", {})
    if not accounts:
        raise RuntimeError(
            "No Gmail profiles configured yet. Authorize one first with:\n"
            "  npm run reconcile -- gmail auth primary --label hisab-kitab\n"
            "  npm run reconcile -- gmail auth finance --dedicated-finance"
        )

    selected = {profile: accounts[profile]} if profile else accounts
    if profile and profile not in accounts:
        raise KeyError(f"Unknown Gmail profile '{profile}'. Configured: {', '.join(accounts)}")

    drop_dir.mkdir(parents=True, exist_ok=True)
    all_receipts: list[Receipt] = []
    saved_attachments: list[str] = []
    scanned_counts: dict[str, int] = {}

    for prof_name, cfg in selected.items():
        svc = _get_service(prof_name, allow_interactive=False)
        query = _build_query(cfg, month)
        msg_ids: list[str] = []
        page_token: str | None = None

        while len(msg_ids) < max_messages_per_account:
            req = svc.users().messages().list(
                userId="me",
                q=query,
                maxResults=min(100, max_messages_per_account - len(msg_ids)),
                pageToken=page_token,
            )
            resp = req.execute()
            for m in resp.get("messages", []):
                msg_ids.append(m["id"])
            page_token = resp.get("nextPageToken")
            if not page_token:
                break

        scanned_counts[prof_name] = len(msg_ids)
        save_att = bool(cfg.get("save_attachments", True))

        for mid in msg_ids:
            msg = svc.users().messages().get(userId="me", id=mid, format="full").execute()
            payload = msg.get("payload") or {}
            headers = {h["name"].lower(): h["value"] for h in payload.get("headers", [])}
            sender = headers.get("from", "")
            subject = headers.get("subject", "")
            date_hdr = headers.get("date", "")

            body_text, attachments = _extract_body_and_attachments(payload)
            rcpt = parse_email_to_receipt(
                message_id=mid,
                sender=sender,
                subject=subject,
                date_header=date_hdr,
                body_text=body_text,
                account_profile=prof_name,
            )
            if rcpt:
                all_receipts.append(rcpt)

            if save_att and attachments:
                for att in attachments:
                    safe_fn = _SAFE_NAME_RE.sub("_", att["filename"])
                    out_path = drop_dir / f"gmail-{prof_name}-{mid[:8]}-{safe_fn}"
                    if not out_path.exists():
                        att_data = (
                            svc.users()
                            .messages()
                            .attachments()
                            .get(userId="me", messageId=mid, id=att["attachmentId"])
                            .execute()
                        )
                        raw_bytes = base64.urlsafe_b64decode(att_data["data"])
                        out_path.write_bytes(raw_bytes)
                    saved_attachments.append(out_path.name)

    out_bundle = drop_dir / "gmail-receipts.json"
    write_json(
        out_bundle,
        {
            "version": 1,
            "source": "gmail",
            "month": month,
            "profiles": list(selected.keys()),
            "receipts": [r.to_dict() for r in all_receipts],
        },
    )
    return {
        "month": month,
        "profiles_scanned": scanned_counts,
        "receipts_extracted": len(all_receipts),
        "attachments_saved": saved_attachments,
        "bundle_path": str(out_bundle),
    }


def print_setup_guide() -> str:
    return (
        "Expen-saur Gmail API Setup (₹0, strictly read-only, multi-account)\n"
        "------------------------------------------------------------------\n"
        "1. Open https://console.cloud.google.com/ -> Create a free project (e.g. 'expen-saur-local').\n"
        "2. APIs & Services -> Library -> Enable 'Gmail API'.\n"
        "3. Google Auth Platform / OAuth consent screen -> External -> Add BOTH of your Gmail addresses under 'Test users'.\n"
        "4. Clients / Credentials -> Create OAuth Client ID -> Application type: 'Desktop app' -> Download JSON.\n"
        f"5. Save the downloaded file to: {CLIENT_SECRET_PATH}\n"
        "   chmod 600 ~/.config/expen-saur/client_secret.json\n"
        "6. Authorize both accounts (read-only):\n"
        "   npm run reconcile -- gmail auth primary --label hisab-kitab\n"
        "   npm run reconcile -- gmail auth finance --dedicated-finance\n"
        "7. Recommended Gmail Filter 'From' query (paste into Gmail Settings -> Filters):\n"
        f"   {recommended_gmail_filter_query()}\n"
    )
