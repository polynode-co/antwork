"""`fetch_platform_posts` with `source`: other people's posts, read by Next.js.

`source="own"` must keep today's call exactly; the discovery sources are
checked here before anything reaches the app, and Next.js's refusals come
back as they are, with the upgrade link on a plan refusal.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

from app.mcp import nextjs_client, server

WID = "ws-1"


def _passthrough(payload, *_a, **_k):
    return payload


def _call(refuse: bool | dict = False, **kwargs):
    calls: dict[str, list] = {"own": [], "discovery": []}

    def own(wid, **body):
        calls["own"].append(body)
        return {"accounts": [], "totalPosts": 0, "activeAccounts": []}

    def discovery(wid, **body):
        calls["discovery"].append(body)
        if isinstance(refuse, dict):
            raise nextjs_client.InternalRefusal(refuse)
        if refuse:
            raise nextjs_client.InternalRefusal(
                {"error": "discovery_requires_upgrade", "message": "A plan limit.", "userMessage": "Upgrade.", "resetsAt": None}
            )
        return {"platform": body["platform"], "source": body["source"], "posts": [{"id": "1", "outlierScore": 3.2}], "postCount": 1}

    async def _wid(_w):
        return WID

    with (
        patch.object(server, "_resolve_wid", side_effect=_wid),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server.nextjs_client, "platform_posts", side_effect=own),
        patch.object(server.nextjs_client, "platform_discovery", side_effect=discovery),
        patch.object(server, "_stamp_connections", side_effect=_passthrough),
        patch.object(server, "_with_first_draft_hint", side_effect=_passthrough),
        patch.object(server, "_signed_avatars", side_effect=lambda accounts: accounts),
        patch.object(server, "cache_social_accounts"),
    ):
        return asyncio.run(server.fetch_platform_posts(**kwargs)), calls


def test_own_is_the_default_and_keeps_its_old_call():
    result, calls = _call(platform="x")
    assert calls["discovery"] == []
    assert calls["own"] == [{"actor_id": "user-1", "platform": "x", "maxPosts": 10}]
    assert result["accounts"] == []


def test_search_without_query_is_refused_before_the_app():
    result, calls = _call(platform="bluesky", source="search")
    assert result["error"] == "invalid_arguments"
    assert "query" in result["message"]
    assert calls["discovery"] == [] and calls["own"] == []


def test_account_without_handle_is_refused():
    result, calls = _call(platform="youtube", source="account", query="ignored")
    assert result["error"] == "invalid_arguments"
    assert "handle" in result["message"]
    assert calls["discovery"] == []


def test_discovery_needs_a_platform():
    result, calls = _call(source="search", query="#buildinpublic")
    assert result["error"] == "invalid_arguments"
    assert "platform" in result["message"]
    assert calls["discovery"] == []


def test_unknown_source_and_out_of_range_days_are_refused():
    assert _call(platform="x", source="viral", query="ai")[0]["error"] == "invalid_arguments"
    assert _call(platform="x", source="search", query="ai", since_days=90)[0]["error"] == "invalid_arguments"


def test_discovery_arguments_on_own_are_refused():
    result, calls = _call(platform="x", query="ai")
    assert result["error"] == "invalid_arguments"
    assert calls["own"] == []


def test_search_reaches_the_discovery_route_with_its_arguments():
    result, calls = _call(platform="bluesky", source="search", query="#buildinpublic", limit=40, account_id="acc-1")
    assert calls["discovery"] == [
        {
            "actor_id": "user-1",
            "platform": "bluesky",
            "source": "search",
            "query": "#buildinpublic",
            "accountId": "acc-1",
            "limit": 25,
        }
    ]
    assert result["posts"][0]["outlierScore"] == 3.2
    assert result["workspaceId"] == WID


def test_a_plan_refusal_comes_back_with_the_upgrade_link():
    result, _calls = _call(platform="x", source="search", query="ai", refuse=True)
    assert result["error"] == "discovery_requires_upgrade"
    assert result["userMessage"] == "Upgrade."
    assert "upgradeUrl" in result
    assert "resetsAt" not in result


def test_discovery_needs_a_platform_and_names_instagram():
    result, _ = _call(source="account", handle="example_geo")
    assert "instagram" in result["message"]


def test_instagram_reconnect_refusal_comes_back_with_its_link():
    link = "https://antwork.io/connect/instagram?loginVia=unified&reauthenticate=true&accountId=ig1"
    result, calls = _call(
        refuse={
            "error": "instagram_reconnect_for_discovery",
            "message": f"Reading other Instagram creators needs the Facebook-based Instagram login. Reconnect: {link}",
            "reauthUrl": link,
            "accountId": "ig1",
            "upgradeUrl": None,
        },
        platform="instagram",
        source="account",
        handle="natgeo",
    )
    assert calls["discovery"][0]["platform"] == "instagram"
    assert result["error"] == "instagram_reconnect_for_discovery"
    assert result["reauthUrl"] == link
    assert "upgradeUrl" not in result


def test_max_posts_is_the_limit_of_a_search():
    # Cursor sent `max_posts` with a search (2026-11); it means `limit` there.
    _, calls = _call(platform="x", source="search", query="ai", max_posts=5)
    assert calls["discovery"][0]["limit"] == 5
    _, calls = _call(platform="x", source="search", query="ai", max_posts=5, limit=7)
    assert calls["discovery"][0]["limit"] == 7


def test_limit_is_max_posts_for_own_posts():
    _, calls = _call(platform="x", limit=4)
    assert calls["own"][0]["maxPosts"] == 4


def test_since_days_on_own_posts_is_ignored_with_a_note():
    # Seven Cursor calls checking whether today's posts went live (2026-11).
    result, calls = _call(platform="facebook", account_id="acc-1", max_posts=5, since_days=1, source="own")
    assert calls["own"] == [{"actor_id": "user-1", "platform": "facebook", "accountId": "acc-1", "maxPosts": 5}]
    assert "since_days" in result["note"]
    assert "error" not in result
