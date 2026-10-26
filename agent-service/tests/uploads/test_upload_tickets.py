"""Upload tickets are opaque ids backed by `upload_tickets/{id}`.

The first version was a signed, readable payload carrying the user and
workspace ids, and the URL sits in a chat transcript and a sandbox's shell
history. Now the URL says nothing: the owner, workspace and target posts are
in Firestore, written at mint (by Next.js, `mintUploadTicket`, whose id and
fields `upload-ticket.test.ts` holds) and spent here once in a transaction.
"""

from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone

import pytest

from app.uploads import tickets

UID, WID = "user-1", "ws-1"


def test_get_returns_the_ticket(ticket_db, write_ticket):
    ticket_id = write_ticket(UID, WID, ["p1"])
    ticket = tickets.get_upload_ticket(ticket_id)
    assert (ticket.id, ticket.uid, ticket.wid, ticket.post_ids) == (ticket_id, UID, WID, ("p1",))


@pytest.mark.parametrize("bad", ["", "short", "x" * 43 + "/", "../" * 15, "a" * 44, "a.b" * 14 + "a"])
def test_malformed_ids_never_reach_firestore(ticket_db, monkeypatch, bad):
    monkeypatch.setattr(tickets, "get_db", lambda: pytest.fail("must not read"))
    with pytest.raises(tickets.InvalidTicket):
        tickets.get_upload_ticket(bad)


def test_unknown_is_invalid(ticket_db):
    with pytest.raises(tickets.InvalidTicket):
        tickets.get_upload_ticket("A" * 43)


def test_expired_is_expired(ticket_db, write_ticket):
    ticket_id = write_ticket(UID, WID, ttl_seconds=600)
    with pytest.raises(tickets.ExpiredTicket):
        tickets.get_upload_ticket(ticket_id, now=time.time() + 601)


def test_consume_is_single_use(ticket_db, write_ticket):
    ticket_id = write_ticket(UID, WID)
    assert tickets.consume_upload_ticket(ticket_id) is True
    assert ticket_db.docs[ticket_id]["used"] is True
    assert tickets.consume_upload_ticket(ticket_id) is False
    with pytest.raises(tickets.UsedTicket):
        tickets.get_upload_ticket(ticket_id)


def test_consume_of_a_vanished_ticket_is_invalid(ticket_db):
    with pytest.raises(tickets.InvalidTicket):
        tickets.consume_upload_ticket("B" * 43)


def test_a_document_missing_its_owner_is_invalid(ticket_db):
    ticket_db.docs["C" * 43] = {"wid": WID, "expireAt": datetime.now(timezone.utc) + timedelta(minutes=5)}
    with pytest.raises(tickets.InvalidTicket):
        tickets.get_upload_ticket("C" * 43)


def test_the_ttl_override_is_declared():
    # A TTL enabled with gcloud alone breaks the next Firestore deploy.
    import json
    from pathlib import Path

    indexes = json.loads((Path(__file__).resolve().parents[3] / "firestore.indexes.json").read_text())
    overrides = {(o["collectionGroup"], o["fieldPath"]): o for o in indexes["fieldOverrides"]}
    assert overrides[("upload_tickets", "expireAt")]["ttl"] is True
