"""Which `redirect_uri` values the authorization server will send a browser to.

A `redirect_uri` is where the consent page sends the user's browser once they
decide, so it must be a place a browser can only *leave* to: a web page, the
user's own machine, or a desktop app. Anything else is refused at registration,
at /authorize, and before /oauth/callback answers.

Allowed (RFC 8252 for the native forms):
- `https://<host>/...`
- `http://` on a loopback host: `localhost`, `127.0.0.0/8`, `[::1]`
- a native app scheme named in `NATIVE_APP_SCHEMES`
- a reverse-domain private-use scheme, `com.example.app:/callback` (RFC 8252 §7.1)

The consent page applies the same rule before it navigates
(`src/lib/oauth-redirect-uri.ts`); `oauth-redirect-uri.test.ts` holds the two
scheme lists equal.
"""

from __future__ import annotations

import ipaddress
import re
from urllib.parse import urlsplit

# Desktop MCP clients that return to themselves through their own URL scheme.
NATIVE_APP_SCHEMES = frozenset(
    {
        "antigravity",
        "claude",
        "cursor",
        "kiro",
        "raycast",
        "trae",
        "vscode",
        "vscode-insiders",
        "windsurf",
        "zed",
    }
)

# RFC 8252 §7.1: a private-use scheme is a reverse domain name the app owns.
_REVERSE_DOMAIN_SCHEME = re.compile(r"^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$")

_LOOPBACK_NAMES = frozenset({"localhost"})


def _is_loopback(host: str | None) -> bool:
    if not host:
        return False
    if host in _LOOPBACK_NAMES:
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        # error-reporting: log-only — a host name is not an IP literal.
        return False


def redirect_display_host(uri: str) -> str:
    """Where the browser goes after consent, as the consent page names it.

    The host for a web or loopback callback (`claude.ai`, `localhost:33418`),
    the scheme and authority for a desktop app (`cursor://anysphere.cursor-mcp`).
    """
    parts = urlsplit(uri)
    scheme = parts.scheme.lower()
    if scheme in ("https", "http"):
        host = parts.hostname or ""
        if ":" in host:
            host = f"[{host}]"
        return f"{host}:{parts.port}" if parts.port else host
    return f"{scheme}://{parts.netloc}" if parts.netloc else f"{scheme}:"


def is_allowed_redirect_uri(uri: str) -> bool:
    """True when a browser may be sent to `uri` after a consent decision."""
    if not isinstance(uri, str) or not uri:
        return False
    # Browsers drop tabs and newlines inside a URL and trim spaces and control
    # characters around it, so the scheme a browser reads may differ from the
    # one parsed here. No legitimate callback carries them: refuse outright.
    if any(ord(ch) <= 0x20 or ord(ch) == 0x7F for ch in uri) or "\\" in uri:
        return False
    try:
        parts = urlsplit(uri)
    except ValueError:
        # error-reporting: log-only — an unparsable URI is the caller's input.
        return False
    scheme = parts.scheme.lower()
    if not scheme or parts.fragment:
        return False
    if scheme == "https":
        return bool(parts.hostname)
    if scheme == "http":
        return _is_loopback(parts.hostname)
    if scheme in NATIVE_APP_SCHEMES:
        return True
    return bool(_REVERSE_DOMAIN_SCHEME.match(scheme))
