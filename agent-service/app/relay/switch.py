"""Whether this service relays to self-hosted instances at all.

Off by default (`SELF_HOSTED_RELAY_ENABLED`). The connector on this host is
then only ever this server: its tools, its descriptions, its instructions.
A self-hosted instance is added to an AI app by its own MCP server URL, as a
custom connector, and signs people in itself.

What off means, in the three places that ask:

- the consent page does not offer "Use my self-hosted Antwork"
  (`self_hosted_relay` in `GET /oauth/consent-request`);
- `POST /oauth/self-hosted` refuses with `relay_off`, before any call to the
  instance (`router.py`);
- a request on a connection made earlier is not forwarded. It is answered with
  `relay_off` and what to do instead, and the stored key is deleted
  (`proxy.refuse_ended`). The grant stays, so the person keeps reading that
  answer rather than a bare sign-in page, until they remove the connector.

Disconnect and revoke keep working either way: they only delete.
"""

from __future__ import annotations

from app import config


def enabled() -> bool:
    return config.SELF_HOSTED_RELAY_ENABLED
