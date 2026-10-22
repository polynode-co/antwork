"""LinkedIn company tags over MCP.

LinkedIn links a mention only on the Page's URN plus its exact registered
name, and a model knows neither. Pinned here: a tag given as the Page URL is
stored as URN + exact name (+ vanity handle), in the shape the publisher reads;
the text must name the company where the link goes; a Page LinkedIn does not
know is refused with LinkedIn's reason; company tags are refused on other
platforms; and tags that are not company tags pass through untouched.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from app.mcp import nextjs_client, server

WID = "ws-1"

ACCOUNTS = {
    "acc-li": {
        "id": "acc-li",
        "workspaceId": WID,
        "platform": "linkedin",
        "accountName": "Iker on LinkedIn",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
    "acc-x": {
        "id": "acc-x",
        "workspaceId": WID,
        "platform": "x",
        "accountName": "Iker on X",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
}

ACME = {"company": {"urn": "urn:li:organization:42", "name": "Acme Inc.", "vanityName": "acme"}}
URL = "https://www.linkedin.com/company/acme/"


@pytest.fixture(autouse=True)
def _write_scope():
    from app.mcp import context

    token = context._scopes.set(frozenset({"read", "write", "publish", "media"}))
    try:
        yield
    finally:
        context._scopes.reset(token)


@pytest.fixture
def drafts():
    written: list[dict] = []

    def _create_draft_post(**kwargs):
        written.append(kwargs)
        return f"post-{len(written)}"

    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "create_draft_post", side_effect=_create_draft_post),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        patch.object(server.analytics, "capture_async"),
    ):
        yield written


def _create(text: str, account_id: str = "acc-li", **kwargs):
    return asyncio.run(server.create_post(text=text, account_id=account_id, **kwargs))


def test_page_url_is_stored_as_urn_and_exact_name(drafts):
    with patch.object(nextjs_client, "find_linkedin_company", return_value=ACME) as lookup:
        result = _create("Shipped it with @Acme Inc. today", user_tags=[{"company": URL}])
    assert result["success"] is True
    lookup.assert_called_once_with(WID, "acc-li", URL)
    assert drafts[0]["user_tags"] == [
        {
            "username": "Acme Inc.",
            "handle": "acme",
            "platformId": "urn:li:organization:42",
            "platform": "linkedin",
            "type": "mention",
        }
    ]


def test_the_models_own_spelling_is_kept_as_the_handle(drafts):
    with patch.object(nextjs_client, "find_linkedin_company", return_value=ACME):
        _create("Thanks @AcmeHQ!", user_tags=[{"company": URL, "username": "AcmeHQ"}])
    assert drafts[0]["user_tags"][0]["username"] == "Acme Inc."
    assert drafts[0]["user_tags"][0]["handle"] == "AcmeHQ"


def test_a_tag_the_text_never_mentions_is_refused(drafts):
    with patch.object(nextjs_client, "find_linkedin_company", return_value=ACME):
        result = _create("No mention here", user_tags=[{"company": URL}])
    assert result["error"] == "linkedin_company_not_in_text"
    assert "@Acme Inc." in result["message"]
    assert drafts == []


def test_unknown_page_is_refused_with_linkedins_reason(drafts):
    refusal = nextjs_client.InternalRefusal(
        {"error": "linkedin_company_not_found", "message": "LinkedIn has no Page at that address."}
    )
    with patch.object(nextjs_client, "find_linkedin_company", side_effect=refusal):
        result = _create("Hi @nope", user_tags=[{"company": "nope"}])
    assert result["error"] == "linkedin_company_not_found"
    assert "no Page" in result["message"]
    assert drafts == []


def test_company_tag_on_another_platform_is_refused(drafts):
    with patch.object(nextjs_client, "find_linkedin_company") as lookup:
        result = _create("Hi @acme", account_id="acc-x", user_tags=[{"company": URL}])
    assert result["error"] == "linkedin_company_wrong_platform"
    lookup.assert_not_called()


def test_other_tags_pass_through_without_a_lookup(drafts):
    person = {
        "username": "Iker",
        "platformId": "urn:li:person:abc",
        "platform": "linkedin",
        "type": "mention",
    }
    with patch.object(nextjs_client, "find_linkedin_company") as lookup:
        _create("Hi @Iker", user_tags=[person])
    lookup.assert_not_called()
    assert drafts[0]["user_tags"] == [person]


def test_instagram_people_tags_are_normalized(drafts):
    ACCOUNTS["acc-ig"] = {**ACCOUNTS["acc-x"], "id": "acc-ig", "platform": "instagram"}
    try:
        _create(
            "Shot with friends",
            account_id="acc-ig",
            user_tags=[{"username": "@Ana.S", "type": "photo_tag", "x": 1.4, "y": 0.2, "mediaIndex": 2}],
        )
    finally:
        ACCOUNTS.pop("acc-ig")
    assert drafts[0]["user_tags"] == [
        {"username": "ana.s", "platform": "instagram", "type": "photo_tag", "x": 1.0, "y": 0.2, "mediaIndex": 2}
    ]


def test_invalid_instagram_username_is_refused(drafts):
    result = _create("Hi", account_id="acc-x", user_tags=[{"username": "ana smith", "type": "photo_tag"}])
    assert result["error"] == "invalid_instagram_tag"
    assert drafts == []
