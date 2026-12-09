"""Questions to Google's Gemini, answered in a form that was agreed on."""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import Callable

import aiohttp

log = logging.getLogger("raza")

URL = "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent"
# The free ones are often overloaded, so the next one is asked when one can't answer.
MODELS = ["gemini-3.5-flash", "gemini-flash-latest", "gemini-flash-lite-latest", "gemini-3.8-flash", "gemini-3.1-flash-lite"]
QUICK = ["gemini-flash-lite-latest", "gemini-3.1-flash-lite", "gemini-3.5-flash", "gemini-flash-latest"]  # for conversations
ONE, ONE_QUICK, ALL = 30, 12, 90  # seconds to wait for one model, and for all of them
REST_FULL, REST_SLOW = 600, 60  # seconds to leave a model alone whose free answers are used up, or that kept us waiting
_rests: dict[str, float] = {}  # model -> until when
HARM = ["HARASSMENT", "HATE_SPEECH", "SEXUALLY_EXPLICIT", "DANGEROUS_CONTENT"]
TEXT, WHOLE, YES_NO = {"type": "STRING"}, {"type": "INTEGER"}, {"type": "BOOLEAN"}


class AiBusy(Exception):
    """No model gave a usable answer."""


def object_of(**fields: dict) -> dict:
    return {"type": "OBJECT", "properties": fields, "required": list(fields)}


def list_of(items: dict, n: int) -> dict:
    return {"type": "ARRAY", "items": items, "minItems": n, "maxItems": n}


def choice(options: list[str]) -> dict:
    return {"type": "STRING", "enum": options}


def text(value: object, most: int) -> str:
    """One line of it. Raises if there is none."""
    out = " ".join(str(value).split())[:most] if isinstance(value, (str, int, float)) else ""
    if not out:
        raise ValueError("a text is missing")
    return out


async def ask[T](http: aiohttp.ClientSession, key: str, prompt: str | list[tuple[str, str]], schema: dict, clean: Callable[[dict], T],
                 system: str = "", quick: bool = False) -> tuple[T, str]:
    """What `clean` made of the answer, and the model that gave it. If `clean` raises, another model is asked.

    prompt: the question, or a whole conversation as ("user" or "model", text). system: what stands above all of it."""
    turns = [("user", prompt)] if isinstance(prompt, str) else prompt
    body = {"contents": [{"role": role, "parts": [{"text": said}]} for role, said in turns],
            "safetySettings": [{"category": f"HARM_CATEGORY_{c}", "threshold": "BLOCK_MEDIUM_AND_ABOVE"} for c in HARM],
            "generationConfig": {"responseMimeType": "application/json", "responseSchema": schema,
                                 "thinkingConfig": {"thinkingLevel": "low"}}}
    if system:
        body["systemInstruction"] = {"parts": [{"text": system}]}
    start = time.monotonic()
    models = QUICK if quick else MODELS
    for model in sorted(models, key=lambda m: _rests.get(m, 0) > start) + models:
        left = ALL - (time.monotonic() - start)
        if left < 5:
            break
        try:
            async with http.post(URL.format(model), json=body, headers={"x-goog-api-key": key},
                                 timeout=aiohttp.ClientTimeout(total=min(ONE_QUICK if quick else ONE, left))) as resp:
                if resp.status != 200:
                    log.warning("%s: HTTP %s %s", model, resp.status, " ".join((await resp.text()).split())[:200])
                    if resp.status == 429:
                        _rests[model] = time.monotonic() + REST_FULL
                    await asyncio.sleep(0.5)
                    continue
                answer = await resp.json()
            parts = answer["candidates"][0]["content"]["parts"]
            said = "".join(p.get("text", "") for p in parts if not p.get("thought"))
            return clean(json.loads(said)), answer.get("modelVersion", model)
        except (aiohttp.ClientError, TimeoutError, ValueError, KeyError, IndexError, TypeError, AttributeError) as exc:
            if isinstance(exc, TimeoutError):
                _rests[model] = time.monotonic() + REST_SLOW
            log.warning("%s: %s %s", model, type(exc).__name__, exc)
    raise AiBusy
