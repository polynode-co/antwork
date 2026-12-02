"""The caller's IP address, for per-address rate limits.

The same rule as `callerIp` in `src/lib/rate-limit.ts`. `X-Forwarded-For` is a
list the caller can start: whatever it sends comes first, and Google's load
balancer appends the real client and its own forwarding-rule IP after it, plus
any Google proxy hops. So the caller is the RIGHTMOST entry that is not one of
ours or Google's. Reading the first entry would let anyone pick their own
rate-limit bucket by sending the header.
"""

from __future__ import annotations

import ipaddress
import os
from typing import Any

# The production load balancer's forwarding-rule IP (the infrastructure repo), plus
# any listed in `TRUSTED_PROXY_IPS` (comma-separated).
_FORWARDING_RULE_IPS = frozenset(
    ip.strip()
    for ip in ["35.244.176.104", *os.environ.get("TRUSTED_PROXY_IPS", "").split(",")]
    if ip.strip()
)

# Never a client: private, loopback, Google's load-balancer proxies and health checkers.
_TRUSTED_NETWORKS = tuple(
    ipaddress.ip_network(net)
    for net in (
        "10.0.0.0/8",
        "172.16.0.0/12",
        "192.168.0.0/16",
        "127.0.0.0/8",
        "35.191.0.0/16",
        "130.211.0.0/22",
        "::1/128",
        "fc00::/7",
    )
)


def _is_trusted_hop(raw: str) -> bool:
    ip = raw[7:] if raw.lower().startswith("::ffff:") else raw
    if ip in _FORWARDING_RULE_IPS:
        return True
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        # error-reporting: log-only — a hop that is not an address is not ours.
        return False
    return any(addr in net for net in _TRUSTED_NETWORKS if net.version == addr.version)


def caller_ip(forwarded_for: str | None, peer: str | None = None) -> str | None:
    """The caller's address from an `X-Forwarded-For` value, else the socket peer.

    None when neither says anything: the caller must treat that as "cannot
    identify", never as one shared bucket every unidentified caller falls into.
    """
    chain = [hop.strip() for hop in (forwarded_for or "").split(",") if hop.strip()]
    for hop in reversed(chain):
        if not _is_trusted_hop(hop):
            return hop
    if chain:
        return chain[0]
    return peer or None


def caller_ip_from_scope(headers: dict[bytes, bytes], scope: Any) -> str | None:
    """`caller_ip` for raw ASGI headers and scope."""
    client = scope.get("client") if isinstance(scope, dict) else None
    return caller_ip(
        headers.get(b"x-forwarded-for", b"").decode("latin-1"),
        client[0] if client else None,
    )
