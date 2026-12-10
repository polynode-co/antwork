"""Preview tokens: which one image `GET /previews/{token}` may read.

Next.js signs them (`src/lib/media/preview-url.ts`) for a post it has just
read for a workspace: the network's own preview image of the post, or the
post's first library file. A token is `<payload b64url>.<sig b64url>`, the
payload compact JSON `{"w": workspace id, "s": source URL, "e": unix seconds}`
and the signature HMAC-SHA256 over the payload's base64url, keyed with
SHA-256 of `media-preview:` + `MCP_CONNECT_SECRET`, the secret both services
already share. `test/fixtures/media-preview-contract.json` pins the format
from both sides.

So the route is not an open proxy: it reads only a source this deployment
signed, before its expiry, and only when the source is either on
`PREVIEW_HOSTS` or a library file under the token's own workspace
(`workspaces/<w>/media/`) in our bucket. Anything else is refused before any
read.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import re
import time
from dataclasses import dataclass
from urllib.parse import unquote, urlparse

from app import config
from app.storage.firebase_storage import is_download_url

#: The hosts (and their subdomains) a network's preview image may come from.
#: `PREVIEW_HOSTS` in `src/lib/media/preview-url.ts` is the same list.
PREVIEW_HOSTS: tuple[str, ...] = (
    "cdninstagram.com",
    "fbcdn.net",
    "ytimg.com",
    "tiktokcdn.com",
    "tiktokcdn-us.com",
    "tiktokcdn-eu.com",
    "pinimg.com",
    "cdn.bsky.app",
    "video.bsky.app",
)

_LIBRARY_PATH = re.compile(r"^/v0/b/([^/]+)/o/(.+)$")
_MAX_TOKEN_CHARS = 8000


class PreviewRefused(Exception):
    """A token this route will not serve: the caller's input, a log line."""

    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


@dataclass(frozen=True)
class PreviewSource:
    workspace_id: str
    url: str
    #: Set for a library file: the bucket and object path to read it from.
    bucket: str | None = None
    path: str | None = None


def is_preview_host(host: str | None) -> bool:
    """Whether *host* is one of `PREVIEW_HOSTS` or a subdomain of one."""
    h = (host or "").lower().rstrip(".")
    return any(h == allowed or h.endswith("." + allowed) for allowed in PREVIEW_HOSTS)


def _key() -> bytes | None:
    secret = config.MCP_CONNECT_SECRET
    if not secret:
        return None
    return hashlib.sha256(f"media-preview:{secret}".encode()).digest()


def _b64decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def sign_preview_token(workspace_id: str, source: str, expires_at: int) -> str:
    """The token Next.js would sign: for tests and local checks."""
    key = _key()
    if key is None:
        raise RuntimeError("MCP_CONNECT_SECRET is not set")
    payload = base64.urlsafe_b64encode(
        json.dumps({"w": workspace_id, "s": source, "e": expires_at}, separators=(",", ":")).encode()
    ).rstrip(b"=")
    sig = base64.urlsafe_b64encode(hmac.new(key, payload, hashlib.sha256).digest()).rstrip(b"=")
    return f"{payload.decode()}.{sig.decode()}"


def _library_file(url: str, workspace_id: str) -> tuple[str, str] | None:
    """`(bucket, path)` of a Storage download URL, or None when it is not one.

    Raises `PreviewRefused` (403) for a download URL that is not a library
    file of *workspace_id* in our bucket.
    """
    if not is_download_url(url):
        return None
    match = _LIBRARY_PATH.match(urlparse(url).path)
    if not match:
        return None
    bucket, path = match.group(1), unquote(match.group(2))
    segments = path.split("/")
    if (
        bucket != config.FIREBASE_STORAGE_BUCKET
        or not path.startswith(f"workspaces/{workspace_id}/media/")
        or any(s in ("", ".", "..") for s in segments)
    ):
        raise PreviewRefused(403, "not_this_workspace", "This file is not one of the workspace's library files.")
    return bucket, path


def verify_preview_token(token: str, now: float | None = None) -> PreviewSource:
    """The source a valid token names. Raises `PreviewRefused` otherwise."""
    token = token[:-4] if token.endswith(".jpg") else token
    key = _key()
    if key is None or not token or len(token) > _MAX_TOKEN_CHARS or token.count(".") != 1:
        raise PreviewRefused(404, "invalid_preview", "No such preview.")
    payload_b64, sig_b64 = token.split(".")
    expected = hmac.new(key, payload_b64.encode(), hashlib.sha256).digest()
    try:
        provided = _b64decode(sig_b64)
        claims = json.loads(_b64decode(payload_b64))
    except (binascii.Error, ValueError):
        # error-reporting: log-only — a caller's malformed token, refused.
        raise PreviewRefused(404, "invalid_preview", "No such preview.") from None
    if not hmac.compare_digest(expected, provided) or not isinstance(claims, dict):
        raise PreviewRefused(404, "invalid_preview", "No such preview.")
    wid, source, exp = claims.get("w"), claims.get("s"), claims.get("e")
    if not isinstance(wid, str) or not wid or not isinstance(source, str) or not isinstance(exp, int):
        raise PreviewRefused(404, "invalid_preview", "No such preview.")
    if exp < (time.time() if now is None else now):
        raise PreviewRefused(410, "preview_expired", "This preview link has expired: read the post again for a new one.")

    try:
        parsed = urlparse(source)
        remote = parsed.scheme == "https" and not parsed.port and not parsed.username and is_preview_host(parsed.hostname)
    except ValueError:
        # error-reporting: log-only — a signed source that will not parse is refused like any other host.
        remote = False
    if remote:
        return PreviewSource(workspace_id=wid, url=source)
    library = _library_file(source, wid)
    if library is None:
        raise PreviewRefused(403, "host_not_allowed", "Previews are read only from the networks' own image hosts.")
    return PreviewSource(workspace_id=wid, url=source, bucket=library[0], path=library[1])
