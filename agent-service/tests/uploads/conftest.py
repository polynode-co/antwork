"""An in-memory `upload_tickets` collection for the ticket and endpoint tests.

Enough of the Firestore surface for `app/uploads/tickets.py`: document
create / get, and a transaction whose `update` writes through. The real client
stalls on this machine rather than failing, so nothing here may reach it.
"""

from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone

import pytest
from google.api_core.exceptions import AlreadyExists

from app.uploads import tickets


class _Snap:
    def __init__(self, data):
        self.exists = data is not None
        self._data = data

    def to_dict(self):
        return dict(self._data) if self._data is not None else None


class _Ref:
    def __init__(self, store: dict, doc_id: str):
        self._store, self.id = store, doc_id

    def create(self, data):
        if self.id in self._store:
            raise AlreadyExists(self.id)
        self._store[self.id] = dict(data)

    def get(self, transaction=None):
        return _Snap(self._store.get(self.id))


class _Collection:
    def __init__(self, store: dict):
        self._store = store

    def document(self, doc_id):
        return _Ref(self._store, doc_id)


class _Transaction:
    def update(self, ref, fields):
        ref._store[ref.id].update(fields)


class FakeTicketDb:
    def __init__(self):
        self.docs: dict[str, dict] = {}

    def collection(self, name):
        assert name == "upload_tickets", name
        return _Collection(self.docs)

    def transaction(self):
        return _Transaction()


@pytest.fixture
def ticket_db(monkeypatch) -> FakeTicketDb:
    db = FakeTicketDb()
    monkeypatch.setattr(tickets, "get_db", lambda: db)
    # The real decorator drives a server-side transaction; the fake applies
    # its writes directly, which is what one uncontended attempt does.
    monkeypatch.setattr(tickets.firestore, "transactional", lambda fn: fn)
    return db


@pytest.fixture
def write_ticket(ticket_db):
    """Write a ticket as `mintUploadTicket` (Next.js) does, the only writer since 2026-10-24.

    The field set is pinned to the TS writer by `test/fixtures/upload-ticket-contract.json`.
    """
    return lambda uid, wid, post_ids=(), *, ttl_seconds=600: _write_ticket(ticket_db, uid, wid, post_ids, ttl_seconds)


def _write_ticket(db: FakeTicketDb, uid: str, wid: str, post_ids, ttl_seconds: int) -> str:
    ticket_id = secrets.token_urlsafe(32)
    db.docs[ticket_id] = {
        "uid": uid,
        "wid": wid,
        "post_ids": list(post_ids)[: tickets.MAX_TICKET_POSTS],
        "expireAt": datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds),
        "used": False,
        "createdAt": datetime.now(timezone.utc),
    }
    return ticket_id
