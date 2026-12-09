"""Google Places text search inside a rectangle, one page at a time."""

from __future__ import annotations

import asyncio

import aiohttp

from .area import Rect
from .engine import PLACES_ENDPOINT, PLACES_PAGE_SIZE, UsageCounter

# Website, phone and rating share one price tier (Text Search Enterprise), so asking for all of
# them costs the same as asking for the website alone.
FIELD_MASK = ",".join(
    ["nextPageToken"] + [f"places.{f}" for f in (
        "id", "displayName", "primaryTypeDisplayName", "formattedAddress", "location",
        "businessStatus", "websiteUri", "nationalPhoneNumber", "internationalPhoneNumber",
        "rating", "userRatingCount", "googleMapsUri",
    )])

class PlacesError(Exception):
    """str() is "code" or "code|detail"; the page turns it into a sentence (err_* in web/lang)."""


class PlacesClient:
    def __init__(self, session: aiohttp.ClientSession, key: str, usage: UsageCounter, budget: int) -> None:
        self._session, self._key, self._usage, self._budget = session, key, usage, budget
        self.requests = 0

    async def page(self, query: str, rect: Rect, country: str, lang: str,
                   token: str | None) -> tuple[list[dict], str | None]:
        """One page (up to 20 places) and the token of the next one, if any."""
        body: dict = {
            "textQuery": query, "pageSize": PLACES_PAGE_SIZE, "languageCode": lang,
            "locationRestriction": {"rectangle": {
                "low": {"latitude": rect.south, "longitude": rect.west},
                "high": {"latitude": rect.north, "longitude": rect.east}}},
        }
        if country:
            body["regionCode"] = country
        if token:
            body["pageToken"] = token

        problem = ""
        for attempt in range(3):
            if self._usage.this_month >= self._budget:
                raise PlacesError("budget")
            # Counted before sending: a request that times out may still be billed.
            self._usage.count()
            self.requests += 1
            try:
                async with self._session.post(
                    PLACES_ENDPOINT, json=body, timeout=aiohttp.ClientTimeout(total=30),
                    headers={"X-Goog-Api-Key": self._key, "X-Goog-FieldMask": FIELD_MASK},
                ) as resp:
                    data = await resp.json(content_type=None) or {}
                    if resp.status == 200:
                        return data.get("places", []), data.get("nextPageToken")
                    problem = data.get("error", {}).get("message", f"HTTP {resp.status}")
                    if resp.status != 429 and resp.status < 500:
                        raise PlacesError(f"google_refused|{problem}")
            except (aiohttp.ClientError, TimeoutError, ValueError) as exc:
                problem = str(exc) or type(exc).__name__
            await asyncio.sleep(2 ** (attempt + 1))
        raise PlacesError(f"google_down|{problem}")
