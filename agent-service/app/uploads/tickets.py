"""One-time tickets for `PUT /uploads/{token}`.

`request_upload_url` mints one for the signed-in user; the upload endpoint
honours it with no bearer, because the client holding the file (a shell, or
Claude's code-execution sandbox) is not the MCP client and has no token of its
own. The ticket is the whole of the authority, so it is:

- signed: the `media-upload` intent of `app/mcp/connect_token.py`, HMAC over
  `{uid, wid, post_ids, jti, exp}` with `MCP_CONNECT_SECRET`. A token for one
  intent cannot be replayed as another.
- short-lived: `UPLOAD_TICKET_TTL` (10 minutes).
- single-use: the endpoint *creates* `upload_tickets/{jti}` before it stores
  anything, and Firestore's create fails if the document exists, so a second
  PUT with the same URL loses the race and gets 410. A Firestore TTL policy on
  `expireAt` (`firestore.indexes.json`) clears spent tickets once they could
  no longer verify anyway.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone

from google.api_core.exceptions import AlreadyExists
from google.cloud.firestore_v1 import SERVER_TIMESTAMP

from app.firestore.client import get_db
from app.mcp.connect_token import ExpiredToken, InvalidToken, _mint, verify_claims

logger = logging.getLogger(__name__)

UPLOAD_INTENT = "media-upload"
UPLOAD_TICKET_TTL = 600
# Posts one upload may attach to. A campaign is a handful of accounts; the cap
# keeps the URL (which carries the ids) a sane length.
MAX_TICKET_POSTS = 20

_COLLECTION = "upload_tickets"

__all__ = [
    "ExpiredToken",
    "InvalidToken",
    "MAX_TICKET_POSTS",
    "UPLOAD_TICKET_TTL",
    "UploadTicket",
    "consume_upload_ticket",
    "mint_upload_ticket",
    "verify_upload_ticket",
]


@dataclass(frozen=True)
class UploadTicket:
    uid: str
    wid: str
    post_ids: tuple[str, ...]
    jti: str
    exp: int


def mint_upload_ticket(
    user_id: str,
    workspace_id: str,
    post_ids: list[str] | None = None,
    *,
    ttl_seconds: int = UPLOAD_TICKET_TTL,
) -> str:
    """Sign a ticket for one upload into *workspace_id*, attaching to *post_ids*.

    Raises RuntimeError when `MCP_CONNECT_SECRET` is not configured.
    """
    return _mint(
        user_id,
        workspace_id,
        UPLOAD_INTENT,
        ttl_seconds,
        extra={"post_ids": list(post_ids or []), "jti": uuid.uuid4().hex},
    )


def verify_upload_ticket(token: str) -> UploadTicket:
    """The ticket *token* carries. Raises `InvalidToken` or `ExpiredToken`."""
    claims = verify_claims(token, UPLOAD_INTENT)
    uid, wid, jti = claims.get("uid"), claims.get("wid"), claims.get("jti")
    post_ids = claims.get("post_ids") or []
    if not all(isinstance(v, str) and v for v in (uid, wid, jti)):
        raise InvalidToken("missing claims")
    if (
        not isinstance(post_ids, list)
        or len(post_ids) > MAX_TICKET_POSTS
        or not all(isinstance(p, str) for p in post_ids)
    ):
        raise InvalidToken("bad post_ids")
    return UploadTicket(uid, wid, tuple(post_ids), jti, int(claims["exp"]))


def consume_upload_ticket(ticket: UploadTicket) -> bool:
    """Spend *ticket*. False when it was already spent.

    Any other Firestore failure propagates: the caller cannot tell whether the
    ticket is fresh, so it must not store the file.
    """
    try:
        get_db().collection(_COLLECTION).document(ticket.jti).create(
            {
                "uid": ticket.uid,
                "workspaceId": ticket.wid,
                "usedAt": SERVER_TIMESTAMP,
                "expireAt": datetime.fromtimestamp(ticket.exp, tz=timezone.utc),
            }
        )
    except AlreadyExists:
        # error-reporting: log-only — the address was used before; the
        # endpoint answers 410, which is the single-use rule working.
        logger.info("[uploads] ticket %s already spent", ticket.jti)
        return False
    return True
