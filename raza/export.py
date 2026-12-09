"""Excel and CSV files from a list of leads."""

from __future__ import annotations

import csv
import io

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Alignment, Font, PatternFill

from .lang import tr

COLUMNS = [  # title, width in Excel, value
    ("x_company", 34, lambda l, lang: l["name"]),
    ("x_type", 20, lambda l, lang: l["type"]),
    ("x_about", 60, lambda l, lang: l["about"]),
    ("email", 30, lambda l, lang: "; ".join(l["emails"])),
    ("phone", 19, lambda l, lang: l["phone_intl"]),
    ("website", 34, lambda l, lang: l["website"]),
    ("address", 40, lambda l, lang: l["address"]),
    ("x_rating", 10, lambda l, lang: l["rating"]),
    ("x_reviews", 12, lambda l, lang: l["reviews"]),
    ("status_label", 14, lambda l, lang: tr(lang, "status_" + l["status"])),
    ("note", 36, lambda l, lang: l["note"]),
    ("x_map", 30, lambda l, lang: l["maps"]),
]


def easiest_first(leads: list[dict]) -> list[dict]:
    """Companies that can be written to come first, then those that can be called."""
    return sorted(leads, key=lambda l: (not l["emails"], not l["phone_intl"], -l["reviews"]))


def to_xlsx(leads: list[dict], lang: str) -> bytes:
    book = Workbook()
    sheet = book.active
    sheet.title = tr(lang, "x_sheet")
    sheet.append([tr(lang, title) for title, _, _ in COLUMNS])
    for lead in easiest_first(leads):
        row = sheet.max_row + 1
        for col, (_, _, value) in enumerate(COLUMNS, 1):
            cell = sheet.cell(row=row, column=col)
            v = value(lead, lang)
            cell.value = ILLEGAL_CHARACTERS_RE.sub("", v) if isinstance(v, str) else v
            if isinstance(v, str):
                cell.data_type = "s"  # text from the web must never become a formula
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    for cell in sheet[1]:
        cell.font = Font(bold=True)
        cell.fill = PatternFill("solid", fgColor="FFD21F")
    for col, (_, width, _) in zip(sheet.columns, COLUMNS):
        sheet.column_dimensions[col[0].column_letter].width = width
    sheet.freeze_panes = "B2"
    sheet.auto_filter.ref = sheet.dimensions
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def to_csv(leads: list[dict], lang: str) -> bytes:
    def safe(v: object) -> object:
        if isinstance(v, str) and v[:1] in ("=", "@", "-", "\t", "\r"):
            return "'" + v
        return "" if v is None else v

    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow([tr(lang, title) for title, _, _ in COLUMNS])
    for lead in easiest_first(leads):
        writer.writerow([safe(value(lead, lang)) for _, _, value in COLUMNS])
    return out.getvalue().encode("utf-8-sig")
