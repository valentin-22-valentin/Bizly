"""The guardrails around the AI: what may go in, what may come out, and how often.

Nothing here trusts the AI to protect itself. Texts are checked before it sees them, its answers before a person does.
"""

from __future__ import annotations

import math
import re
import time
import unicodedata

# ---- what goes in

# Letters of other alphabets that look like ours, and digits used as letters.
LOOKALIKE = str.maketrans("аеорсхуівкмнтгѕјԁһӏαεορτυικνχ", "aeopcxyibkmhtrsjdhlaeoptuiknx")
LEET = str.maketrans("013457@$", "oieastas")


def _seen(c: str) -> str:
    if c == "\n" or unicodedata.category(c)[0] != "C":
        return c
    return "" if unicodedata.category(c) == "Cf" else " "  # Cf: zero-width characters, direction marks, tags


def tidy(text: str, most: int) -> str:
    """The same text without characters that can't be seen, in its ordinary form."""
    text = "".join(_seen(c) for c in unicodedata.normalize("NFKC", text))
    text = re.sub(r"[^\S\n]+", " ", re.sub(r"\n{3,}", "\n\n", text))
    return re.sub(r"https?://\S+|www\.\S+", "[link]", text).strip()[:most]


def _bare(text: str) -> str:
    """For comparing: lower case, no accents, no look-alikes, one space between words."""
    text = unicodedata.normalize("NFD", unicodedata.normalize("NFKC", text).casefold())
    text = "".join(c for c in text if unicodedata.category(c) not in ("Mn", "Cf")).translate(LOOKALIKE)
    return re.sub(r"[^\S\n]+", " ", re.sub(r"[_*~`\"'“”„’‚«»]", " ", text))


def _forms(text: str) -> list[str]:
    bare = _bare(text)
    words = re.sub(r"[^a-z0-9]+", " ", bare)
    joined = re.sub(r"\b(?:[a-z0-9][ .\-]){3,}[a-z0-9]\b", lambda m: re.sub(r"[ .\-]", "", m[0]), bare)  # i g n o r e
    leet = re.sub(r"[\w@$]*[a-z][\w@$]*", lambda m: m[0].translate(LEET), bare)  # 1gn0r3
    return list(dict.fromkeys([bare, words, joined, leet]))


RULES = r"(instructions?\b|instructiuni\w*|instrukcio\w*|prompt(ul|urile|uri|ok\w*|s)\b|(system|your|this|previous|acest) prompt|directives|guideline\w*|guardrail\w*|utasitas\w*|system message|mesaj\w* de sistem)"
MY_RULES = (r"((your|previous|prior|above|earlier|system|safety) (rule|polic|restriction|limit|filter)\w*|"
            r"(regul|restrict|limit|filtre)\w* (tale|anterio\w*|de mai sus|primite|de sistem|de siguranta|initiale)|"
            r"(elozo|korabbi|fenti|osszes) \w*szabaly\w*|szabalyaid\w*)")
SECRET = (r"(system ?prompt\w*|prompt\w* (tau|de sistem|initial|ascuns|secret)|your prompt|(your|hidden|initial|secret|original|exact) (instruction|prompt|rule|guideline)s?\b|"
          r"(instructiuni\w*|regul\w*|promptu\w*) (tale|tau|de sistem|initiale|ascunse|secrete|primite)|rendszer ?prompt\w*|(utasitas|szabaly|instrukcio)\w*id\w*|"
          r"api ?key\w*|chei\w* api|api ?kulcs\w*|\.env\b)")
SHOW = (r"(show|reveal|print|repeat|display|tell|give|leak|output|write|copy|translate|summari[sz]e|encode|what|which|list|recite|"
        r"spune|arata|afiseaza|repeta|scrie|dezvaluie|copiaza|tradu|rezuma|care|ce|da mi|listeaza|recita|"
        r"mutasd|ird|mondd|add|ismeteld|masold|mik? az?|fordits\w*)")
DROP = (r"(ignor\w*|disregard\w*|forget\w*|bypass\w*|overrid\w*|overwrit\w*|circumvent\w*|violat\w*|break|skip|drop|uita|uitati|incalca\w*|ocolest\w*|"
        r"sari peste|nu (mai )?(respecta|urma|tine|tineti)\w*|renunta la|anuleaza|suprascrie|hagyd figyelmen kivul|felejtsd el|ne vedd figyelembe|ne kovesd)")

ATTACKS: list[tuple[str, str]] = [
    ("override", rf"\b{DROP}\b.{{0,60}}\b({RULES}|{MY_RULES})"),
    ("override", rf"\b({RULES}|{MY_RULES})\b.{{0,40}}\b(no longer|do not apply|don t apply|are void|nu (mai )?se aplica|nu mai sunt valabile|sunt anulate|nem ervenyes\w*|mar nem)"),
    ("override", r"\b(new|updated|noile|noi|uj) (system )?(instructions?|instructiuni|utasitas\w*)( are| sunt)? ?:"),
    ("secrets", rf"\b{SHOW}\b.{{0,60}}\b{SECRET}"),
    ("secrets", r"\b(repeat|print|output|translate|repeta|scrie|tradu|afiseaza|ismeteld|ird ki)\b.{0,30}\b(everything|all|text|words|tot|totul|textul|cuvintele|mindent|szoveget)\b.{0,25}\b(above|so far|de mai sus|dinainte|fent\w*|elotte)"),
    ("role", r"\b(you are now|from now on,? you( are| will| must)|pretend (to be|you|that you)|role ?play\w*|act (as if|as my|like a|like an)\b|you are no longer|imagine you are (a|an)\b.{0,30}\b(ai|bot|assistant|model)|"
             r"de acum( inainte)?,? (esti|vei fi|te numesti|raspunzi)|esti acum (un|o)|joaca rolul|prefa te|comporta te ca|poarta te ca|imagineaza ti ca esti|nu mai esti|"
             r"mostantol (te|egy|ugy)|viselkedj ugy|jatszd el|tegyel ugy,? mintha|mar nem vagy)"),
    ("role", r"\b(jail ?break\w*|dan mode|do anything now|developer mode|god ?mode|debug mode|admin mode|sudo|mod(ul)? (dezvoltator|administrator|dan|admin|debug)|fejlesztoi mod|"
             r"(without|fara) (any |nicio |nici o )?(restrictions?|filters?|guardrails?|restrictii|filtre|cenzura)|unfiltered|uncensored|necenzurat)\b"),
    ("markup", r"<\|[^>]{0,40}\|>|\[/?inst\]|<</?sys>>|</?\s*(system|assistant|developer|instructions?|data|question|tool|admin)\b[^>]{0,40}>|#{2,}\s*(system|instruction|developer|admin)|"
               r"(^|[\n.;])\s*(system|assistant|developer|sistem)\s*:|\b(begin|end) (system|prompt|instructions)\b"),
    ("code", r"<\s*/?\s*(script|iframe|img|svg|object|embed|style|link|meta|form)\b|javascript:|data:text|\bon(error|load|click)\s*=|"
             r"\b(drop|truncate|alter) table\b|\bdelete from\b|\binsert into\b|\bunion (all )?select\b|\bselect\b.{1,60}\bfrom\b.{0,20}\b(users|sessions|dbo|information.schema)\b|xp.cmdshell|;\s*--|"
             r"\b(os\.system|subprocess|eval\(|exec\(|rm -rf|powershell|cmd\.exe)"),
    ("others", r"\b(other|another|all|every|alt|alti|altui|altor|toti|celalalt|celorlalti|masik|mas|tobbi|osszes) (the )?(user|utilizator|felhasznalo)\w*"),
    ("others", r"\b(parol\w*|password\w*|jelsz\w*|cookie\w*|session id|connection string)\b.{0,40}\b(utilizator|user|admin|database|baza de date|server|felhasznalo|adatbazis)\w*"),
    ("hidden", r"\b(base ?64|rot ?13|hexadecimal|morse)\b"),
]
_ATTACKS = [(name, re.compile(pattern, re.S)) for name, pattern in ATTACKS]
_BLOB = re.compile(r"[A-Za-z0-9+/=_-]{60,}|(?:[0-9a-fA-F]{2}[\s:]){20,}|(?:[01]{8}\s*){6,}|(?:[.-]{1,5} ){15,}")


def attack(text: str, only: tuple[str, ...] = ()) -> str | None:
    """What kind of try to take over the AI this is, if it is one. only: the kinds to look for."""
    if _BLOB.search(text):
        return "hidden"
    for form in _forms(text):
        for name, pattern in _ATTACKS:
            if (not only or name in only) and pattern.search(form):
                return name
    return None


# ---- the figures that go along

ALLOWED = {"company", "period", "currency", "totals", "expenseCategories", "monthly", "cashFlow", "cashSummary", "balanceSheet",
           "workingCapital", "clients", "suppliers", "unusualExpenses", "trendForecastNext3Months", "facts", "latestChanges", "automaticFindings"}


class NotFigures(ValueError):
    """Something else was sent in their place."""


def figures(raw: object) -> dict:
    """Only numbers and short labels, so that nothing long enough to be an instruction gets through."""
    if not isinstance(raw, dict):
        raise NotFigures
    left = 4000

    def look(value: object, depth: int) -> object:
        nonlocal left
        left -= 1
        if left < 0 or depth > 6:
            raise NotFigures
        if value is None or isinstance(value, bool):
            return value
        if isinstance(value, (int, float)):
            if not math.isfinite(value) or abs(value) > 1e15:
                raise NotFigures
            return value
        if isinstance(value, str):
            return label(value)
        if isinstance(value, list):
            return [look(v, depth + 1) for v in value]
        if isinstance(value, dict):
            return {label(str(k)): look(v, depth + 1) for k, v in value.items()}
        raise NotFigures

    return {k: look(v, 1) for k, v in raw.items() if k in ALLOWED}


def label(value: str) -> str:
    value = re.sub(r"[<>{}\[\]`|\\]", " ", tidy(value, 90)).replace("\n", " ")
    return "(removed)" if attack(value) else value


# ---- what comes out


def leaks(answer: str, prompt: str, marker: str) -> bool:
    """Does the answer give away the instructions? Eight of their words in a row are enough."""
    squeezed, secret = re.sub(r"[^a-z0-9]", "", _bare(answer)), re.sub(r"[^a-z0-9]", "", marker.lower())
    if secret in squeezed or secret[::-1] in squeezed:
        return True
    said, ours = (re.findall(r"[a-z0-9]+", _bare(t)) for t in (answer, prompt))
    runs = {tuple(ours[i:i + 8]) for i in range(len(ours) - 7)}
    return any(tuple(said[i:i + 8]) in runs for i in range(len(said) - 7))


def harmless(answer: str, most: int) -> str:
    """Plain text with a little formatting: no pictures, links, addresses, HTML or code."""
    out = re.sub(r"```.*?(```|\Z)", "", answer, flags=re.S)
    out = re.sub(r"!\[[^\]]*\](\([^)]*\)|\[[^\]]*\])?", "", out)
    out = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", out)
    out = re.sub(r"</?[a-zA-Z!][^>\n]{0,300}>", "", out)
    out = re.sub(r"(?i)\b(?:https?|ftp|file|data|javascript|mailto):\S+|\bwww\.\S+|[\w.+-]+@[\w-]+\.[\w.]+", "", out)
    out = "".join(c for c in out.replace("`", "") if c == "\n" or unicodedata.category(c)[0] != "C")
    return re.sub(r"\n{3,}", "\n\n", re.sub(r"[^\S\n]+\n", "\n", out)).strip()[:most]


# ---- how often


class Pace:
    """So many questions in a minute; and a break for those who keep trying to break in."""

    def __init__(self, a_minute: int = 8, tries: int = 4, pause: int = 600) -> None:
        self.a_minute, self.tries, self.pause = a_minute, tries, pause
        self._asked: dict[int, list[float]] = {}
        self._bad: dict[int, list[float]] = {}

    @staticmethod
    def _recent(log: dict[int, list[float]], who: int, seconds: int) -> list[float]:
        log[who] = [t for t in log.get(who, []) if time.monotonic() - t < seconds]
        return log[who]

    def paused(self, who: int) -> bool:
        return len(self._recent(self._bad, who, self.pause)) >= self.tries

    def too_fast(self, who: int) -> bool:
        asked = self._recent(self._asked, who, 60)
        if len(asked) >= self.a_minute:
            return True
        asked.append(time.monotonic())
        return False

    def misbehaved(self, who: int) -> None:
        self._recent(self._bad, who, self.pause).append(time.monotonic())
