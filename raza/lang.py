"""The page's own texts (web/lang/*.json), for files made on the server."""

from __future__ import annotations

import json
from pathlib import Path

from .catalog import LANGUAGES

_FOLDER = Path(__file__).resolve().parent.parent / "web" / "lang"
_TEXTS = {lang: json.loads((_FOLDER / f"{lang}.json").read_text(encoding="utf-8")) for lang in LANGUAGES}


def _plural(lang: str, n: int) -> str:
    if n == 1:
        return "one"
    if lang == "ro" and (n == 0 or 1 <= n % 100 <= 19):
        return "few"
    return "other"


def tr(lang: str, key: str, **values: object) -> str:
    text = _TEXTS[lang][key]
    if isinstance(text, dict):
        text = text[_plural(lang, values["n"])]
    for name, value in values.items():
        text = text.replace(f"{{{name}}}", str(value))
    return text
