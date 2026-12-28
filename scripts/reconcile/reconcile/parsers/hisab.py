"""Parser for optional plain-text Hisab / manual cash notes dropped alongside statements."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

_LINE_AMT_RE = re.compile(r"(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\b", re.I)


def is_hisab_text(path: Path) -> bool:
    if path.suffix.lower() not in {".txt", ".md"}:
        return False
    name = path.name.lower()
    return "hisab" in name or "notes" in name or "cash" in name


def parse_hisab_text(path: Path) -> list[dict[str, Any]]:
    notes: list[dict[str, Any]] = []
    for idx, raw in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        amounts = [round(float(m.group(1).replace(",", "")), 2) for m in _LINE_AMT_RE.finditer(line)]
        notes.append({"line": idx, "text": line, "amounts": amounts, "file": path.name})
    return notes
