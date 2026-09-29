"""The voice sample `get_post_context` hands the model, per account.

On 2026-09-29 every personal-LinkedIn draft in prd was being written with no
voice at all: the stored-posts fallback's query lacked a composite index, and
one try around the whole function turned that into an empty sample for every
account in the call, X included. Pinned here: each source fails on its own,
and our own query failing is reported as an exception, not a warning.
"""

from __future__ import annotations

import asyncio
import logging
from unittest.mock import patch

from app.mcp import server

WID = "ws-1"

LI_PERSONAL = {"id": "acc-li", "platform": "linkedin", "accountType": "personal"}
X_ACCOUNT = {"id": "acc-x", "platform": "x"}

STORED = [{"text": "I shipped a thing", "publishedAt": "2026-09-16", "metrics": {"likes": 3}}]
FETCHED = {"acc-x": [{"text": "short and punchy", "publishedAt": "2026-09-16"}]}


def _run(accounts, *, stored=None, stored_error=None, fetched=None, fetch_error=None):
    def _stored(*_a, **_k):
        if stored_error:
            raise stored_error
        return stored or []

    async def _fetched(*_a, **_k):
        if fetch_error:
            raise fetch_error
        return fetched or {}

    with (
        patch.object(server, "get_published_posts_for_account", side_effect=_stored),
        patch.object(server, "_fetch_recent_posts_for_platforms", side_effect=_fetched),
    ):
        return asyncio.run(server._context_posts_for_accounts(WID, accounts, 15))


def test_personal_linkedin_reads_what_antwork_published():
    out = _run([LI_PERSONAL], stored=STORED)
    assert [p["text"] for p in out["acc-li"]] == ["I shipped a thing"]


def test_stored_query_failing_does_not_blank_the_other_accounts(caplog):
    with caplog.at_level(logging.ERROR, logger="app.mcp.server"):
        out = _run(
            [LI_PERSONAL, X_ACCOUNT],
            stored_error=RuntimeError("400 The query requires an index"),
            fetched=FETCHED,
        )
    assert out["acc-li"] == []
    assert [p["text"] for p in out["acc-x"]] == ["short and punchy"]
    # An exception record (exc_info set) is what the logging bridge turns into
    # a `$exception`; a bare warning would have gone unnoticed again.
    assert any(r.exc_info for r in caplog.records)


def test_platform_fetch_failing_keeps_the_stored_sample():
    out = _run([LI_PERSONAL, X_ACCOUNT], stored=STORED, fetch_error=RuntimeError("timeout"))
    assert [p["text"] for p in out["acc-li"]] == ["I shipped a thing"]
    assert out["acc-x"] == []
