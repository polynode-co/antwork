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


def test_an_unknown_source_follows_the_term_sent_with_it():
    result, calls = _call(platform="x", source="viral", query="ai")
    assert calls["discovery"][0]["source"] == "search"
    assert result["note"] == 'source "viral" is not "own", "search" or "account"; read as source="search".'
    _, calls = _call(platform="x", source="creator", handle="someone")
    assert calls["discovery"][0]["source"] == "account"


def test_an_unknown_source_with_both_terms_is_still_two_reads():
    result, calls = _call(platform="x", source="viral", query="ai", handle="someone")
    assert result["error"] == "invalid_arguments"
    assert "two reads" in result["message"]
    assert calls["own"] == [] and calls["discovery"] == []


def test_a_listed_source_is_read_whatever_its_case_or_quoting():
    for sent in ("Own", ' "own" ', ""):
        result, calls = _call(platform="x", source=sent)
        assert len(calls["own"]) == 1
        assert "note" not in result
    _, calls = _call(platform="x", source="SEARCH", query="ai")
    assert calls["discovery"][0]["source"] == "search"


def test_a_network_name_as_source_picks_that_network():
    result, calls = _call(source="LinkedIn")
    assert calls["own"] == [{"actor_id": "user-1", "platform": "linkedin", "maxPosts": 10}]
    assert 'source "LinkedIn"' in result["note"]
    # A platform or an account already named wins.
    _, calls = _call(source="linkedin", platform="x")
    assert calls["own"][0]["platform"] == "x"
    _, calls = _call(source="linkedin", account_id="acc-1")
    assert "platform" not in calls["own"][0]


def test_out_of_range_days_read_as_the_nearer_end_with_a_note():
    result, calls = _call(platform="x", source="search", query="ai", since_days=90)
    assert calls["discovery"][0]["sinceDays"] == 30
    assert result["note"] == "since_days is 1-30; read as 30, not 90."
    _, calls = _call(platform="x", source="account", handle="someone", since_days=0)
    assert calls["discovery"][0]["sinceDays"] == 1


def test_source_is_advertised_as_its_three_values():
    by_name = {t.name: t for t in asyncio.run(server.mcp.list_tools())}
    schema = by_name["fetch_platform_posts"].input_schema["properties"]["source"]
    assert schema["enum"] == list(server._DISCOVERY_SOURCES)
    assert schema.get("default") is None


def test_the_description_states_the_source_pairing_before_anything_else():
    # handle/query sent without their source, and invented sources, were refused
    # on the first call: the pairing rule leads the description.
    by_name = {t.name: t for t in asyncio.run(server.mcp.list_tools())}
    description = by_name["fetch_platform_posts"].description or ""
    lead = description.split('`source="own"` (default)')[0]
    for rule in ('no `source`, no `query`, no `handle`', '`source="search"` with `query`', '`source="account"` with `handle`'):
        assert rule in lead
    assert "`nextCursor` as given" in lead


def test_an_invented_source_reads_own_posts_and_names_the_other_reads():
    # "connected" with an own account_id meant the account's own posts; refused,
    # the same call came back (#424).
    result, calls = _call(account_id="acc-1", source="connected", since_days=7)
    assert calls["own"] == [{"actor_id": "user-1", "accountId": "acc-1", "maxPosts": 10}]
    assert calls["discovery"] == []
    assert 'source "connected" is not "own", "search" or "account"; read as source="own"' in result["note"]
    assert 'source="search" with query' in result["note"]
    assert "since_days applies" in result["note"]


def test_an_invented_source_passes_argument_validation():
    # The enum is advertised, not enforced, so the tool reads the value itself.
    tool = next(t for t in server.mcp._tool_manager.list_tools() if t.name == "fetch_platform_posts")
    assert tool.fn_metadata.arg_model.model_validate({"source": "platform"}).source == "platform"


def test_discovery_arguments_on_an_explicit_own_are_refused():
    result, calls = _call(platform="x", query="ai", source="own")
    assert result["error"] == "invalid_arguments"
    assert 'query needs source="search"' in result["message"]
    assert calls["own"] == [] and calls["discovery"] == []


def test_a_handle_without_source_reads_that_creator():
    # Models sent a handle alone and repeated it after the refusal (#362).
    result, calls = _call(platform="instagram", handle="example_geo", since_days=30, max_posts=10)
    assert calls["own"] == []
    assert calls["discovery"] == [
        {"actor_id": "user-1", "platform": "instagram", "source": "account", "handle": "example_geo", "sinceDays": 30, "limit": 10}
    ]
    assert result["note"] == 'read as source="account" (a handle with no source).'


def test_a_query_without_source_reads_as_a_search():
    result, calls = _call(platform="x", query="day 1 reel", max_posts=5)
    assert calls["discovery"][0]["source"] == "search"
    assert calls["discovery"][0]["limit"] == 5
    assert result["note"] == 'read as source="search" (a query with no source).'


def test_an_inferred_search_still_needs_a_platform():
    result, calls = _call(account_id="acc-1", query="day 1 reel")
    assert result == {
        "error": "invalid_arguments",
        "message": 'platform is required with source="search" (x, youtube, bluesky, mastodon or instagram).',
    }
    assert calls["own"] == [] and calls["discovery"] == []


def test_a_query_and_a_handle_without_source_are_two_reads():
    result, _ = _call(platform="x", query="ai", handle="someone")
    assert 'source="search" and query' in result["message"]
    assert 'source="account" and handle' in result["message"]


def test_the_named_retry_goes_through():
    _, calls = _call(platform="instagram", handle="example_geo", source="account", since_days=30)
    assert calls["discovery"][0]["handle"] == "example_geo"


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
        handle="example_geo",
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
