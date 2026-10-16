"""One-time tickets for `PUT /uploads/{ticket}`.

`add_media(upload=...)` mints one for the signed-in user; the upload endpoint
honours it with no bearer, because the client holding the file (a shell, or
Claude's code-execution sandbox) is not the MCP client and has no token of its
own. The ticket is the whole of the authority, so it is:

- opaque: 32 random bytes, urlsafe. It carries nothing; the user, workspace
  and target posts live in `upload_tickets/{id}`, written at mint. The URL
  sits in a chat transcript and a sandbox's shell history, so it should say
  nothing about who it is for. (The first version was a readable, signed
  payload carrying the uid and workspace id.)
- short-lived: `UPLOAD_TICKET_TTL` (10 minutes) to *start* the upload. A 1 GB
  video can take longer than that to arrive, so the expiry is checked when
  the request comes in, not when it finishes.
- single-use: the endpoint spends it in a transaction after the bytes arrive
  (`used: false` → `true`); a second PUT with the same URL gets 410. A
  Firestore TTL policy on `expireAt` (`firestore.indexes.json`) deletes the
  documents once they can no longer be used anyway.
"""

from __future__ import annotations

import logging
import re
import secrets
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from google.cloud import firestore
from google.cloud.firestore_v1 import SERVER_TIMESTAMP

from app.firestore.client import get_db

logger = logging.getLogger(__name__)

UPLOAD_TICKET_TTL = 600
# Posts one upload may attach to: the versions of one post, one per account.
MAX_TICKET_POSTS = 20

_COLLECTION = "upload_tickets"
# `secrets.token_urlsafe(32)` is 43 characters of [A-Za-z0-9_-]. Anything else
# is refused before it becomes a Firestore document path.
_TICKET_ID = re.compile(r"[A-Za-z0-9_-]{43}")

__all__ = [
    "ExpiredTicket",
    "InvalidTicket",
    "MAX_TICKET_POSTS",
    "UPLOAD_TICKET_TTL",
    "UploadTicket",
    "UsedTicket",
    "consume_upload_ticket",
    "get_upload_ticket",
    "mint_upload_ticket",
]


class InvalidTicket(Exception):
    """Not a ticket we issued: malformed or unknown."""


class ExpiredTicket(Exception):
    """A ticket we issued, past its `expireAt`."""


class UsedTicket(Exception):
    """A ticket that already carried an upload."""


@dataclass(frozen=True)
class UploadTicket:
    id: str
    uid: str
    wid: str
    post_ids: tuple[str, ...]
    expire_at: datetime


def mint_upload_ticket(
    user_id: str,
    workspace_id: str,
    post_ids: list[str] | None = None,
    *,
    ttl_seconds: int = UPLOAD_TICKET_TTL,
) -> str:
    """Issue a ticket for one upload into *workspace_id*, attaching to *post_ids*.

    Returns the opaque ticket id. Raises whatever Firestore raises: without the
    document there is no ticket.
    """
    ticket_id = secrets.token_urlsafe(32)
    get_db().collection(_COLLECTION).document(ticket_id).create(
        {
            "uid": user_id,
            "wid": workspace_id,
            "post_ids": list(post_ids or [])[:MAX_TICKET_POSTS],
            "expireAt": datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds),
            "used": False,
            "createdAt": SERVER_TIMESTAMP,
        }
    )
    return ticket_id


def _parse(ticket_id: str, data: dict | None) -> UploadTicket:
    if not data:
        raise InvalidTicket("unknown")
    uid, wid, post_ids, expire_at = data.get("uid"), data.get("wid"), data.get("post_ids") or [], data.get("expireAt")
    if not (isinstance(uid, str) and uid and isinstance(wid, str) and wid):
        raise InvalidTicket("missing owner")
    if not isinstance(post_ids, list) or not all(isinstance(p, str) for p in post_ids):
        raise InvalidTicket("bad post_ids")
    if not isinstance(expire_at, datetime):
        raise InvalidTicket("no expiry")
    return UploadTicket(ticket_id, uid, wid, tuple(post_ids[:MAX_TICKET_POSTS]), expire_at)


def get_upload_ticket(ticket_id: str, *, now: float | None = None) -> UploadTicket:
    """The ticket *ticket_id* names, if it can still carry an upload.

    Raises `InvalidTicket`, `ExpiredTicket` or `UsedTicket`; any other
    Firestore failure propagates (the caller cannot tell whether the ticket
    is good, so it must not store the file).
    """
    if not isinstance(ticket_id, str) or not _TICKET_ID.fullmatch(ticket_id):
        raise InvalidTicket("malformed")
    snap = get_db().collection(_COLLECTION).document(ticket_id).get()
    data = snap.to_dict() if snap.exists else None
    ticket = _parse(ticket_id, data)
    if (data or {}).get("used"):
        raise UsedTicket(ticket_id)
    if ticket.expire_at.timestamp() <= (time.time() if now is None else now):
        raise ExpiredTicket(ticket_id)
    return ticket


def _spend(transaction, ref) -> bool:
    snap = ref.get(transaction=transaction)
    if not snap.exists:
        raise InvalidTicket("unknown")
    if (snap.to_dict() or {}).get("used"):
        return False
    transaction.update(ref, {"used": True, "usedAt": SERVER_TIMESTAMP})
    return True


def consume_upload_ticket(ticket_id: str) -> bool:
    """Spend the ticket. False when it was already spent.

    Read and write in one transaction, so of two PUTs racing with the same
    address exactly one sees `used: false`. Expiry is not checked here: it
    bounds when an upload may start, and `get_upload_ticket` checked that when
    the request came in.
    """
    db = get_db()
    ref = db.collection(_COLLECTION).document(ticket_id)
    spent = firestore.transactional(_spend)(db.transaction(), ref)
    if not spent:
        # error-reporting: log-only — the address was used before; the
        # endpoint answers 410, which is the single-use rule working.
        logger.info("[uploads] ticket already spent")
    return spent
