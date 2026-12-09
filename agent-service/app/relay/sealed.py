"""Encryption at rest for a self-hosted instance's API key.

The Python twin of `src/lib/crypto/sealed.ts`, in the same format, so one set of
keys and one re-seal script cover both halves:

- With `DATA_ENCRYPTION_KEYS` (`id:base64key,...`, current first) a value reads
  `dek:<id>:<base64url(iv | tag | ciphertext)>`, AES-256-GCM under
  HMAC-SHA256(key, "antwork-sealed:<label>").
- Without it, the legacy key sha256("<label>:<MCP_CONNECT_SECRET>"), no prefix.

`test/unit/sealed-python-twin.test.ts` opens a value this module sealed with
`sealed.ts`, so the two cannot drift apart unnoticed.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import os
import re
import secrets

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

_PREFIX = "dek:"
_ID = re.compile(r"^[a-z0-9]{1,16}$")


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def data_keys(env: str | None = None) -> list[tuple[str, bytes]]:
    """The configured data keys, current first. Malformed entries are skipped."""
    raw = os.environ.get("DATA_ENCRYPTION_KEYS", "") if env is None else env
    out: list[tuple[str, bytes]] = []
    for entry in raw.split(","):
        key_id, _, b64 = entry.strip().partition(":")
        if not key_id or not b64 or not _ID.match(key_id) or any(k == key_id for k, _ in out):
            continue
        try:
            key = base64.b64decode(b64, validate=False)
        except (binascii.Error, ValueError):
            # error-reporting: log-only — a malformed entry is skipped, as sealed.ts skips it.
            continue
        if len(key) == 32:
            out.append((key_id, key))
    return out


def _subkey(key: bytes, label: str) -> bytes:
    return hmac.new(key, f"antwork-sealed:{label}".encode(), hashlib.sha256).digest()


def _legacy_key(label: str) -> bytes | None:
    secret = os.environ.get("MCP_CONNECT_SECRET", "")
    if not secret:
        return None
    return hashlib.sha256(f"{label}:{secret}".encode()).digest()


def _encrypt(key: bytes, plain: str) -> str:
    iv = secrets.token_bytes(12)
    sealed = AESGCM(key).encrypt(iv, plain.encode("utf-8"), None)
    # cryptography appends the tag; sealed.ts stores iv | tag | ciphertext.
    body, tag = sealed[:-16], sealed[-16:]
    return _b64url_encode(iv + tag + body)


def _decrypt(key: bytes, encoded: str) -> str | None:
    try:
        raw = _b64url_decode(encoded)
    except (binascii.Error, ValueError):
        # error-reporting: log-only — not a sealed value; callers read it as "no key".
        return None
    if len(raw) < 29:
        return None
    iv, tag, body = raw[:12], raw[12:28], raw[28:]
    try:
        return AESGCM(key).decrypt(iv, body + tag, None).decode("utf-8")
    except (InvalidTag, UnicodeDecodeError):
        # error-reporting: log-only — tampered, or its key was dropped; callers read it as "no key".
        return None


def seal(label: str, plain: str) -> str | None:
    """Seal under the current data key, or the legacy key while none is configured."""
    keys = data_keys()
    if keys:
        key_id, key = keys[0]
        return f"{_PREFIX}{key_id}:{_encrypt(_subkey(key, label), plain)}"
    legacy = _legacy_key(label)
    return _encrypt(legacy, plain) if legacy else None


def open_sealed(label: str, sealed: object) -> str | None:
    """Open a value sealed under any listed data key or the legacy key."""
    if not isinstance(sealed, str) or not sealed:
        return None
    if sealed.startswith(_PREFIX):
        key_id, sep, rest = sealed[len(_PREFIX):].partition(":")
        if not sep or not key_id:
            return None
        for listed_id, key in data_keys():
            if listed_id == key_id:
                return _decrypt(_subkey(key, label), rest)
        return None
    legacy = _legacy_key(label)
    return _decrypt(legacy, sealed) if legacy else None
