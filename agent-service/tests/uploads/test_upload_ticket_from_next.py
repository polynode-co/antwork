"""A ticket Next.js mints is one this service honours, field for field.

`POST /api/v1/media` `{upload}` writes the `upload_tickets` document from
TypeScript (`src/lib/media/upload-ticket.ts`) and hands out this service's
`PUT /uploads/{ticket}`. `test/fixtures/upload-ticket-contract.json` is the
document the TS wrote (pinned by `test/unit/upload-ticket.test.ts`); here it
goes into the in-memory collection as Firestore would return it, and the
ticket module must read it, honour it until it expires, and spend it once.
It also holds the document to the one `mint_upload_ticket` writes, key for
key, so neither side can add or rename a field alone.
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

import pytest

from app.uploads import tickets

FIXTURE = json.loads(
    (Path(__file__).resolve().parents[3] / "test/fixtures/upload-ticket-contract.json").read_text()
)


def _as_firestore(value):
    """The fixture's JSON stand-ins as Firestore hands them back."""
    if isinstance(value, dict):
        if "__timestamp" in value:
            return datetime.fromisoformat(value["__timestamp"].replace("Z", "+00:00"))
        if value.get("__serverTimestamp"):
            return datetime.fromisoformat(FIXTURE["now"].replace("Z", "+00:00"))
        return {k: _as_firestore(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_as_firestore(v) for v in value]
    return value


@pytest.fixture
def next_ticket(ticket_db):
    assert FIXTURE["collection"] == "upload_tickets"
    ticket_db.docs[FIXTURE["ticketId"]] = _as_firestore(FIXTURE["doc"])
    return FIXTURE["ticketId"]


def _ts(iso: str) -> float:
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp()


def test_the_id_is_one_the_endpoint_accepts():
    assert tickets._TICKET_ID.fullmatch(FIXTURE["ticketId"])


def test_it_reads_the_owner_workspace_and_posts(next_ticket):
    ticket = tickets.get_upload_ticket(next_ticket, now=_ts(FIXTURE["now"]))
    assert (ticket.uid, ticket.wid) == ("u1", "ws1")
    assert len(ticket.post_ids) == tickets.MAX_TICKET_POSTS
    assert ticket.expire_at.timestamp() - _ts(FIXTURE["now"]) == tickets.UPLOAD_TICKET_TTL


def test_it_expires_when_the_agent_s_own_would(next_ticket):
    with pytest.raises(tickets.ExpiredTicket):
        tickets.get_upload_ticket(next_ticket, now=_ts(FIXTURE["now"]) + tickets.UPLOAD_TICKET_TTL)


def test_it_is_spent_once(next_ticket):
    assert tickets.consume_upload_ticket(next_ticket) is True
    assert tickets.consume_upload_ticket(next_ticket) is False
    with pytest.raises(tickets.UsedTicket):
        tickets.get_upload_ticket(next_ticket, now=_ts(FIXTURE["now"]))


def test_it_has_exactly_the_fields_the_agent_writes(ticket_db):
    agent_id = tickets.mint_upload_ticket("u1", "ws1", ["p1"])
    assert set(ticket_db.docs[agent_id]) == set(FIXTURE["doc"])
