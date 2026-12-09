"""Reads company websites and finds the email addresses on them."""

from __future__ import annotations

import asyncio
import html as html_lib
import json
import logging
import random
import re
import time
from dataclasses import dataclass
from datetime import date
from functools import cached_property
from pathlib import Path
from typing import Iterable, Mapping
from urllib.parse import unquote, urljoin, urlparse, urlunparse
from urllib.robotparser import RobotFileParser

import aiohttp
from bs4 import BeautifulSoup

log = logging.getLogger("raza")

PLACES_ENDPOINT = "https://places.googleapis.com/v1/places:searchText"
PLACES_PAGE_SIZE = 20  # API maximum per page

MAX_HTML_BYTES = 3 * 1024 * 1024  # don't download more than 3 MB of HTML per page

# Places often lists a social profile or directory page instead of a real website.
SKIP_DOMAINS = (
    "facebook.com", "instagram.com", "linkedin.com", "twitter.com", "x.com",
    "youtube.com", "tiktok.com", "linktr.ee", "yelp.com", "google.com",
    "business.site", "g.page", "goo.gl", "nextdoor.com", "angi.com",
    "homeadvisor.com", "healthgrades.com", "zocdoc.com", "bbb.org",
)

# Used when fake-useragent is not installed.
UA_POOL = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/130.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/129.0.0.0 Safari/537.36 Edg/129.0.0.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/130.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) "
    "Version/17.6 Safari/605.1.15",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/130.0.0.0 Safari/537.36",
)

# ---- emails

# The look-behind and the limits keep it quick on pages with megabytes of embedded images.
EMAIL_RE = re.compile(r"(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,200}\.[A-Za-z]{2,24}")
ASSET_SUFFIX_RE = re.compile(
    r"\.(?:png|jpe?g|gif|webp|avif|svg|bmp|ico|css|js|mjs|json|woff2?|ttf|eot|mp4|webm|pdf)$",
    re.I,
)
JUNK_LOCAL_RE = re.compile(
    r"^(?:[0-9a-f]{16,}|no-?reply|do-?not-?reply|user(?:name)?|name|email|"
    r"your[._-]?(?:name|email)|john[._-]?doe|jane[._-]?doe|example|test)$",
    re.I,
)
JUNK_EMAIL_DOMAINS = {
    "example.com", "example.org", "example.net", "domain.com", "yourdomain.com",
    "yoursite.com", "mysite.com", "website.com", "company.com", "address.com",
    "email.com", "test.com", "sentry.io", "wixpress.com", "sentry.wixpress.com",
    "sentry-next.wixpress.com", "godaddy.com",
}
# Shared inboxes that a small business actually reads, ranked ahead of others.
ROLE_PREFIXES = (
    "info", "contact", "office", "hello", "admin", "frontdesk", "front.desk",
    "appointments", "schedule", "reception", "service", "sales", "support", "team",
)
FREE_MAIL = {
    "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.hu", "live.com", "yahoo.com", "yahoo.ro", "ymail.com",
    "icloud.com", "aol.com", "freemail.hu", "citromail.hu", "t-online.hu", "gmx.de", "gmx.at", "web.de",
    "t-online.de", "indamail.hu", "vipmail.hu", "upcmail.hu", "digikabel.hu", "chello.hu", "invitel.hu",
}
CONTACT_LINK_RE = re.compile(
    r"contact|about|team|staff|get-in-touch|reach-us|"
    r"kapcsolat|el[eé]rhet[oő]s[eé]g|r[oó]lunk|impress?z?um|kontakt|despre|echipa",
    re.I,
)
PRIMARY_CONTACT_RE = re.compile(r"contact|kapcsolat|el[eé]rhet[oő]s[eé]g|kontakt", re.I)
FALLBACK_CONTACT_PATHS = ("/contact", "/contact-us", "/about", "/about-us")
FALLBACK_CONTACT_PATHS_RO = ("/contact", "/contacte", "/despre-noi", "/despre")
FALLBACK_CONTACT_PATHS_HU = ("/kapcsolat", "/elerhetoseg", "/rolunk", "/impresszum")


@dataclass(frozen=True)
class Config:
    places_api_key: str | None
    concurrency: int = 8  # websites looked at in parallel
    min_delay: float = 0.5  # seconds to wait between two requests to the same site
    max_delay: float = 1.5
    request_timeout: float = 15.0
    max_contact_pages: int = 4
    max_emails: int = 3
    respect_robots: bool = True
    places_budget: int = 900  # max Places requests per calendar month


@dataclass
class Page:
    """A fetched HTML page. `url` is the final URL after redirects."""

    url: str
    html: str
    headers: Mapping[str, str]
    ssl_verified: bool

    @cached_property
    def soup(self) -> BeautifulSoup:
        return BeautifulSoup(self.html, "html.parser")


def normalize_url(raw: str) -> str | None:
    """Add a scheme, lowercase the host, and drop tracking params (utm_*, gclid...)."""
    raw = (raw or "").strip()
    if not raw:
        return None
    if not re.match(r"^https?://", raw, re.I):
        raw = "https://" + raw
    parsed = urlparse(raw)
    if not parsed.netloc:
        return None
    query = "&".join(
        kv for kv in parsed.query.split("&")
        if kv and not kv.lower().startswith(("utm_", "gclid", "fbclid", "y_source"))
    )
    return urlunparse((parsed.scheme.lower(), parsed.netloc.lower(), parsed.path or "/", "", query, ""))


def host_key(url: str) -> str:
    """'https://WWW.Example.com:443/x' -> 'example.com' (used for dedup & same-site checks)."""
    host = (urlparse(url).hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def domain_matches(host: str, domain: str) -> bool:
    return host == domain or host.endswith("." + domain)


class RateLimiter:
    """Waits a little, at random, between two requests to the same site."""

    def __init__(self, min_delay: float, max_delay: float) -> None:
        self._min, self._max = min_delay, max(max_delay, min_delay)
        self._lock = asyncio.Lock()
        self._next_allowed = 0.0

    async def wait(self) -> None:
        async with self._lock:
            delay = self._next_allowed - time.monotonic()
            if delay > 0:
                await asyncio.sleep(delay)
            self._next_allowed = time.monotonic() + random.uniform(self._min, self._max)


class UserAgentProvider:
    """The browser name sent to each site. One site always gets the same one."""

    def __init__(self) -> None:
        self._faker = None
        try:
            from fake_useragent import UserAgent

            self._faker = UserAgent(platforms="desktop")
        except Exception:  # not installed, or its data file failed to load
            self._faker = None
        self._per_host: dict[str, str] = {}

    def _random(self) -> str:
        if self._faker is not None:
            try:
                return self._faker.random
            except Exception:
                pass
        return random.choice(UA_POOL)

    def for_host(self, host: str) -> str:
        if host not in self._per_host:
            self._per_host[host] = self._random()
        return self._per_host[host]


class RetryableStatus(Exception):
    """Raised for HTTP 429/5xx responses that are worth retrying."""


class HttpClient:
    def __init__(self, session: aiohttp.ClientSession, cfg: Config) -> None:
        self._session = session
        self._cfg = cfg
        self._ua = UserAgentProvider()
        self._limiters: dict[str, RateLimiter] = {}
        self._robots: dict[str, RobotFileParser] = {}

    def _limiter(self, url: str) -> RateLimiter:
        host = host_key(url)
        if host not in self._limiters:
            self._limiters[host] = RateLimiter(self._cfg.min_delay, self._cfg.max_delay)
        return self._limiters[host]

    def _headers(self, url: str) -> dict[str, str]:
        return {
            "User-Agent": self._ua.for_host(host_key(url)),
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
            "Upgrade-Insecure-Requests": "1",
        }

    async def _robots_allowed(self, url: str) -> bool:
        parsed = urlparse(url)
        base = f"{parsed.scheme}://{parsed.netloc}"
        rp = self._robots.get(base)
        if rp is None:
            rp = RobotFileParser()
            try:
                await self._limiter(url).wait()
                async with self._session.get(
                    base + "/robots.txt",
                    headers=self._headers(url),
                    ssl=False,  # robots.txt is public; don't fail over a bad cert here
                    timeout=aiohttp.ClientTimeout(total=10),
                ) as resp:
                    if resp.status in (401, 403):
                        rp.disallow_all = True
                    elif resp.status >= 400:
                        rp.allow_all = True
                    else:
                        rp.parse((await resp.text(errors="replace")).splitlines())
            except Exception:  # unreachable robots.txt -> treat as "no restrictions"
                rp.allow_all = True
            self._robots[base] = rp
        return rp.can_fetch("*", url)

    async def fetch(self, url: str, retries: int = 2) -> Page | None:
        """GET an HTML page. Returns None on any non-recoverable failure (never raises)."""
        if self._cfg.respect_robots and not await self._robots_allowed(url):
            log.debug("robots.txt disallows %s", url)
            return None

        verify_ssl = True
        for attempt in range(retries + 1):
            await self._limiter(url).wait()
            try:
                return await self._get(url, verify_ssl)
            except aiohttp.ClientSSLError as exc:
                # Expired / self-signed / wrong-host certs are common on small-business sites.
                # Retry once without verification - we only read public HTML.
                if verify_ssl:
                    log.debug("SSL problem on %s (%s) - retrying without verification", url, exc)
                    verify_ssl = False
                    continue
                log.debug("SSL failure on %s even without verification: %s", url, exc)
                return None
            except aiohttp.ClientConnectorError as exc:  # DNS failure, refused, unreachable
                log.debug("Cannot connect to %s: %s", url, exc)
                return None
            except (asyncio.TimeoutError, TimeoutError):
                log.debug("Timeout on %s (attempt %d/%d)", url, attempt + 1, retries + 1)
            except RetryableStatus as exc:
                log.debug("%s on %s (attempt %d/%d)", exc, url, attempt + 1, retries + 1)
            except (aiohttp.ClientError, UnicodeError, ValueError) as exc:
                log.debug("HTTP error on %s: %s", url, exc)
                return None
            if attempt < retries:
                await asyncio.sleep(2 ** attempt + random.random())  # exponential backoff
        return None

    async def _get(self, url: str, verify_ssl: bool) -> Page | None:
        async with self._session.get(
            url,
            headers=self._headers(url),
            ssl=verify_ssl,
            allow_redirects=True,
            max_redirects=10,
        ) as resp:
            if resp.status == 429 or resp.status >= 500:
                raise RetryableStatus(f"HTTP {resp.status}")
            if resp.status >= 400:
                log.debug("HTTP %d on %s", resp.status, url)
                return None
            content_type = resp.headers.get("Content-Type", "")
            if content_type and "html" not in content_type.lower():
                return None

            # Stream with a size cap so a huge page can't eat memory.
            chunks: list[bytes] = []
            size = 0
            async for chunk in resp.content.iter_chunked(64 * 1024):
                chunks.append(chunk)
                size += len(chunk)
                if size >= MAX_HTML_BYTES:
                    break
            html = b"".join(chunks).decode(resp.charset or "utf-8", errors="replace")
            return Page(url=str(resp.url), html=html, headers=resp.headers, ssl_verified=verify_ssl)


class UsageCounter:
    """Places requests sent per calendar month, kept on disk (cost guard)."""

    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._path = path
        try:
            self._usage: dict[str, int] = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self._usage = {}

    @property
    def this_month(self) -> int:
        return int(self._usage.get(date.today().strftime("%Y-%m"), 0))

    def count(self) -> None:
        self._usage[date.today().strftime("%Y-%m")] = self.this_month + 1
        tmp = self._path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self._usage, indent=2), encoding="utf-8")
        tmp.replace(self._path)  # atomic: never leaves a half-written file


def _decode_cloudflare_email(encoded: str) -> str | None:
    """Cloudflare 'Email Address Obfuscation' stores emails XOR-ed with the first byte."""
    try:
        key = int(encoded[:2], 16)
        return "".join(chr(int(encoded[i:i + 2], 16) ^ key) for i in range(2, len(encoded), 2))
    except (ValueError, IndexError):
        return None


def _clean_email(candidate: str) -> str | None:
    email = unquote(candidate).strip().strip(".,;:'\"<>()[]").lower()
    if email.startswith("mailto:"):
        email = email[7:]
    email = re.sub(r"^(?:u00[0-9a-f]{2})+", "", email)  # what is left of "\u003e" in scripts
    match = EMAIL_RE.fullmatch(email)
    if not match:
        # e.g. "%20info@site.com" or "u003einfo@site.com" leftovers -> take the embedded address
        found = EMAIL_RE.search(email)
        if not found:
            return None
        email = found.group(0)
    local, _, domain = email.rpartition("@")
    if (
        not local
        or len(email) > 254
        or ASSET_SUFFIX_RE.search(email)
        or domain in JUNK_EMAIL_DOMAINS
        or JUNK_LOCAL_RE.match(local)
        or ".." in email
    ):
        return None
    return email


def extract_emails(page: Page) -> list[str]:
    """All plausible emails on a page, in order of discovery (deduplicated)."""
    found: dict[str, None] = {}  # insertion-ordered set

    def add(raw: str | None) -> None:
        email = _clean_email(raw) if raw else None
        if email:
            found.setdefault(email, None)

    soup = page.soup
    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        if href.lower().startswith("mailto:"):
            for part in unquote(href[7:]).split("?")[0].split(","):
                add(part)
        elif "/cdn-cgi/l/email-protection#" in href:
            add(_decode_cloudflare_email(href.split("#", 1)[1]))
    for el in soup.find_all(attrs={"data-cfemail": True}):
        add(_decode_cloudflare_email(el["data-cfemail"]))

    # Raw HTML also catches emails in footers, JSON-LD schema and inline scripts.
    text = html_lib.unescape(page.html)
    for match in EMAIL_RE.finditer(text):
        if match.start() > 0 and text[match.start() - 1] == "@":
            continue  # "@user@mastodon.social" is a fediverse handle, not an email
        add(match.group(0))
    return list(found)


def rank_emails(emails: Iterable[str], site_host: str) -> list[str]:
    """On-domain first, then shared role inboxes (info@, office@...), then shortest."""

    def key(email: str) -> tuple[int, int, int]:
        local, _, domain = email.partition("@")
        on_domain = domain_matches(domain, site_host) or domain_matches(site_host, domain)
        is_role = local.startswith(ROLE_PREFIXES)
        return (0 if on_domain else 1, 0 if is_role else 1, len(email))

    return sorted(set(emails), key=key)


class EmailFinder:
    def __init__(self, http: HttpClient, cfg: Config) -> None:
        self._http = http
        self._cfg = cfg

    def _contact_pages(self, home: Page) -> list[str]:
        site = host_key(home.url)
        seen: set[str] = {home.url.rstrip("/")}
        candidates: list[tuple[int, str]] = []
        for a in home.soup.find_all("a", href=True):
            href = a["href"].strip()
            if href.startswith(("mailto:", "tel:", "javascript:", "#")):
                continue
            url = urljoin(home.url, href).split("#", 1)[0]
            if host_key(url) != site or url.rstrip("/") in seen:
                continue
            path = urlparse(url).path
            text = a.get_text(" ", strip=True)
            if CONTACT_LINK_RE.search(path) or CONTACT_LINK_RE.search(text):
                seen.add(url.rstrip("/"))
                priority = 0 if PRIMARY_CONTACT_RE.search(path + " " + text) else 1
                candidates.append((priority, url))
        if not candidates:  # nothing linked - guess the usual WordPress slugs
            paths = {"hu": FALLBACK_CONTACT_PATHS_HU, "ro": FALLBACK_CONTACT_PATHS_RO}.get(
                site.rpartition(".")[2], FALLBACK_CONTACT_PATHS)
            candidates = [(1, urljoin(home.url, p)) for p in paths]
        candidates.sort(key=lambda c: c[0])  # stable: contact pages first
        return [url for _, url in candidates[: self._cfg.max_contact_pages]]

    async def find(self, home: Page) -> list[str]:
        site = host_key(home.url)
        emails = extract_emails(home)

        def has_on_domain() -> bool:
            return any(domain_matches(e.partition("@")[2], site) for e in emails)

        if not has_on_domain():
            for url in self._contact_pages(home):
                page = await self._http.fetch(url, retries=1)
                if page:
                    emails.extend(e for e in extract_emails(page) if e not in emails)
                if has_on_domain():
                    break  # good enough - save requests
        ranked = rank_emails(emails, site)
        if has_on_domain():  # then a foreign company address is most likely the web designer's
            ranked = [e for e in ranked if domain_matches(e.partition("@")[2], site)
                      or e.partition("@")[2] in FREE_MAIL]
        return ranked[: self._cfg.max_emails]
