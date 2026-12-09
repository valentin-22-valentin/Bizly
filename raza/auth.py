"""Passwords and sessions. Neither is stored as it is: the database only has fingerprints of them."""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import time
import unicodedata

SESSION_DAYS = 30
USERNAME = re.compile(r"[\w.-]{3,30}")
MIN_PASSWORD, MAX_PASSWORD = 8, 200
TRIES, WITHIN = 8, 300  # wrong passwords allowed for one name, in this many seconds

_N, _R, _P = 2**15, 8, 1


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    secret = unicodedata.normalize("NFKC", password).encode("utf-8", "surrogatepass")
    return hashlib.scrypt(secret, salt=salt, n=n, r=r, p=p, maxmem=256 * n * r, dklen=32)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"scrypt${_N}${_R}${_P}${salt.hex()}${_scrypt(password, salt, _N, _R, _P).hex()}"


NOBODY = hash_password(secrets.token_hex(16))  # checked for unknown names, so that they take just as long


def check_password(password: str, stored: str) -> bool:
    try:
        _, n, r, p, salt, digest = stored.split("$")
        return hmac.compare_digest(_scrypt(password, bytes.fromhex(salt), int(n), int(r), int(p)).hex(), digest)
    except ValueError:
        return False  # not one of ours: somebody typed it into the table by hand


def new_token() -> str:
    return secrets.token_urlsafe(32)


def fingerprint(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Throttle:
    """Stops somebody from trying one password after the other."""

    def __init__(self) -> None:
        self._failed: dict[str, list[float]] = {}

    def blocked(self, name: str) -> bool:
        recent = [t for t in self._failed.get(name, []) if time.monotonic() - t < WITHIN]
        if recent:
            self._failed[name] = recent
        else:
            self._failed.pop(name, None)
        return len(recent) >= TRIES

    def failed(self, name: str) -> None:
        self._failed.setdefault(name, []).append(time.monotonic())

    def passed(self, name: str) -> None:
        self._failed.pop(name, None)
