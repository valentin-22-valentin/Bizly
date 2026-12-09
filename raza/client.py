"""Whose program this is. Every client has a folder in clienti/: its name, logo, colour, database and the parts it gets.

clienti/demo     the one we show: the accounting figures of the example company come from the database
clienti/schelet  the bare frame: copy the folder for a new client and change client.json
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PARTS = ["b2b", "b2c", "firma"]


@dataclass(frozen=True)
class Client:
    id: str
    name: str
    folder: Path
    port: int
    database: str | None  # None: DB_NAME in .env
    color: str
    parts: tuple[str, ...]
    example: bool  # everybody may look at the companies in the database that belong to nobody

    @property
    def logo(self) -> Path:
        return next((p for p in (self.folder / "logo.svg", self.folder / "logo.png") if p.exists()), ROOT / "web" / "bizly.svg")

    @property
    def icon(self) -> Path:
        return next((p for p in (self.folder / "icon.svg", self.folder / "icon.png") if p.exists()), ROOT / "web" / "icon.svg")

    @property
    def cookie(self) -> str:  # the same browser may be logged in to two of them on one computer
        return "search_session" if self.id == "demo" else f"session_{self.id}"


def load(id_: str = "demo") -> Client:
    folder = ROOT / "clienti" / id_
    if not re.fullmatch(r"\w+", id_) or not (folder / "client.json").exists():
        raise SystemExit(f"  No such client: clienti\\{id_}\\client.json")
    raw = json.loads((folder / "client.json").read_text(encoding="utf-8-sig"))
    database = raw.get("database")
    if database is not None and not re.fullmatch(r"\w{1,60}", database):
        raise SystemExit("  client.json: database may only contain letters, digits and _")
    color = raw.get("color", "")
    return Client(
        id=id_, name=str(raw.get("name") or "Bizly")[:40], folder=folder, port=int(raw.get("port", 8420)), database=database,
        color=color if re.fullmatch(r"#[0-9a-fA-F]{6}", color) else "#ffd21f",
        parts=tuple(p for p in PARTS if p in raw.get("parts", PARTS)) or tuple(PARTS),
        example=bool(raw.get("example")))
