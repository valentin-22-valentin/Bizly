"""Reads one company's website: what it says about itself, and how to reach it."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from urllib.parse import urlparse

from .engine import EmailFinder, HttpClient, Page

SOCIAL = {
    "facebook": re.compile(r"(?:^|\.)(?:facebook|fb)\.com$"),
    "instagram": re.compile(r"(?:^|\.)instagram\.com$"),
    "linkedin": re.compile(r"(?:^|\.)linkedin\.com$"),
    "tiktok": re.compile(r"(?:^|\.)tiktok\.com$"),
    "youtube": re.compile(r"(?:^|\.)(?:youtube\.com|youtu\.be)$"),
}
NOT_A_PROFILE = re.compile(r"/(?:sharer|share|plugins|dialog|intent|embed|watch|tr)\b", re.I)
NOT_ABOUT_THEM = re.compile(
    r"cookie|gdpr|javascript|just another wordpress|lorem ipsum|un alt site wordpress|"
    r"enable js|browser|copyright|all rights reserved|toate drepturile|coming soon|under construction", re.I)
ABOUT_LENGTH = 260


@dataclass
class Site:
    url: str
    about: str = ""
    social: dict[str, str] = field(default_factory=dict)
    emails: list[str] = field(default_factory=list)


def shorten(text: str) -> str:
    """At most ABOUT_LENGTH characters, cut after a sentence if there is one, else after a word."""
    text = " ".join(text.split())
    if len(text) <= ABOUT_LENGTH:
        return text
    cut = text[:ABOUT_LENGTH]
    end = max(cut.rfind(". "), cut.rfind("! "))
    return cut[: end + 1] if end > 90 else cut.rsplit(" ", 1)[0].rstrip(",;:-– ") + "…"


def _descriptions(page: Page):
    """Candidates, best first: what the company wrote for search engines, then its opening paragraph."""
    soup = page.soup
    for attrs in ({"name": re.compile("^description$", re.I)}, {"property": "og:description"}):
        for meta in soup.find_all("meta", attrs=attrs):
            yield meta.get("content") or ""
    for script in soup.find_all("script", type="application/ld+json"):
        try:
            data = json.loads(script.string or "")
        except (ValueError, TypeError):
            continue
        nodes = data if isinstance(data, list) else data.get("@graph", [data]) if isinstance(data, dict) else []
        for node in nodes if isinstance(nodes, list) else []:
            if isinstance(node, dict) and isinstance(node.get("description"), str):
                yield node["description"]
    for p in soup.find_all("p", limit=40):
        text = p.get_text(" ", strip=True)
        if len(text) >= 80:
            yield text


def describe(page: Page) -> str:
    for text in _descriptions(page):
        text = shorten(text)
        if len(text) >= 40 and not NOT_ABOUT_THEM.search(text):
            return text
    return ""


def social_links(page: Page) -> dict[str, str]:
    out: dict[str, str] = {}
    for a in page.soup.find_all("a", href=True):
        href = a["href"].strip()
        try:
            parsed = urlparse(href)
            host = (parsed.hostname or "").lower()
        except ValueError:
            continue
        if parsed.scheme in ("http", "https") and parsed.path.strip("/") and not NOT_A_PROFILE.search(href):
            for name, pattern in SOCIAL.items():
                if pattern.search(host):
                    out.setdefault(name, href)
    return out


class SiteReader:
    def __init__(self, http: HttpClient, emails: EmailFinder) -> None:
        self._http, self._emails = http, emails

    async def read(self, url: str) -> Site | None:
        page = await self._http.fetch(url, retries=1)
        if page is None:
            return None
        return Site(url=page.url, about=describe(page), social=social_links(page),
                    emails=await self._emails.find(page))
