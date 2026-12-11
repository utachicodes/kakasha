"""Self-hosted accounts: PBKDF2 password hashing and HMAC session tokens.

No external auth provider is required. Tokens are bearer tokens of the
form ``<user_id>.<expiry_unix>.<hmac_sha256>`` signed with AUTH_SECRET
(set a strong value in production; the default exists only so local
development works out of the box).
"""
from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
import time

from . import store

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_ITERATIONS = 200_000
_TOKEN_TTL_SECONDS = 30 * 24 * 3600


def _secret() -> bytes:
    return os.environ.get("AUTH_SECRET", "dev-secret-change-me-in-production").encode()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, _ITERATIONS)
    return salt.hex() + "$" + digest.hex()


def verify_password(password: str, stored: str) -> bool:
    try:
        salt_hex, digest_hex = stored.split("$", 1)
        digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt_hex), _ITERATIONS)
    except Exception:
        return False
    return hmac.compare_digest(digest.hex(), digest_hex)


def make_token(user_id: int) -> str:
    expiry = int(time.time()) + _TOKEN_TTL_SECONDS
    payload = f"{user_id}.{expiry}"
    sig = hmac.new(_secret(), payload.encode(), hashlib.sha256).hexdigest()
    return f"{payload}.{sig}"


def parse_token(token: str) -> int | None:
    try:
        uid_s, expiry_s, sig = token.split(".", 2)
        payload = f"{uid_s}.{expiry_s}"
        expected = hmac.new(_secret(), payload.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return None
        if int(expiry_s) < int(time.time()):
            return None
        return int(uid_s)
    except Exception:
        return None


def user_id_for_token(token: str | None) -> str | None:
    if not token:
        return None
    uid = parse_token(token)
    return f"u{uid}" if uid is not None else None


def register(email: str, password: str):
    email = email.strip().lower()
    if not _EMAIL_RE.match(email):
        raise ValueError("invalid email address")
    if len(password) < 8:
        raise ValueError("password must be at least 8 characters")
    if store.get_user_by_email(email) is not None:
        raise ValueError("an account with this email already exists")
    uid = store.create_user(email, hash_password(password))
    return uid, make_token(uid)


def authenticate(email: str, password: str):
    email = email.strip().lower()
    row = store.get_user_by_email(email)
    if row is None or not verify_password(password, row["password_hash"]):
        return None
    uid = int(row["id"])
    return uid, make_token(uid)
