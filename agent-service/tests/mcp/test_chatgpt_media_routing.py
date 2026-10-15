"""Attaching a chat file on ChatGPT, and the three ways it dead-ended.

A real prd session on 2026-08-31 (19:19-19:21 Madrid): `create_post` ok,
`attach_chatgpt_file` refused, `get_post` ok — and the model then told the user
"use Add media on the post card above", which on ChatGPT does nothing at all.
The user was left with a drafted post, an unattached image and no working path.

Three separate defects lined up to produce that, and each is pinned here.
"""

from __future__ import annotations

import re
from pathlib import Path

SERVER = (Path(__file__).resolve().parents[2] / "app" / "mcp" / "server.py").read_text()
MAIN = (Path(__file__).resolve().parents[2] / "app" / "main.py").read_text()
CONTEXT = (Path(__file__).resolve().parents[2] / "app" / "mcp" / "context.py").read_text()


def _docstring_of(source: str, func: str) -> str:
    """The body of `func` up to the end of its docstring."""
    start = source.index(f"async def {func}(")
    opening = source.index('"""', start)
    closing = source.index('"""', opening + 3)
    return source[opening:closing]


class TestGetPostRoutesOnTheRightFlag:
    """`hostSupportsUi` says a card rendered. It does NOT say a button works."""

    def test_names_the_actions_flag_as_the_one_to_route_on(self):
        doc = _docstring_of(SERVER, "get_post")
        assert "hostSupportsUiActions" in doc
        assert "ROUTE ON THIS ONE" in doc

    def test_no_longer_tells_the_model_to_use_add_media_on_a_ui_host(self):
        # The exact sentence that produced the dead end: it routed on
        # `hostSupportsUi`, which is True on ChatGPT, where the button is inert.
        doc = _docstring_of(SERVER, "get_post")
        assert "Use this for media-attach routing: if True" not in doc
        assert "tell the user to drop the file on Add media" not in doc

    def test_both_flags_are_still_returned(self):
        # The fix is which flag the guidance names, not dropping either.
        assert 'post["hostSupportsUi"] = host_supports_ui()' in SERVER
        assert 'post["hostSupportsUiActions"] = host_supports_ui_actions()' in SERVER


class TestAttachChatgptFileRefusal:
    """The refusal has to be diagnosable and has to route somewhere that works."""

    def test_logs_the_shape_of_the_rejected_reference(self):
        # prd sent `file_id='sediment://file_...'`. The log recorded only
        # `client` and `file_id`, so what `download_url` actually contained —
        # the field that was rejected — was unknowable after the fact.
        assert "_url_scheme(file.download_url)" in SERVER
        assert "_url_host(file.download_url)" in SERVER
        assert "url_is_file_id" in SERVER

    def test_never_logs_the_url_itself(self):
        # A working `download_url` is a signed URL, i.e. a credential.
        warn = SERVER[SERVER.index("[MCP attach_chatgpt_file] unusable download_url") :][:600]
        assert "file.download_url," not in warn

    def test_stops_blaming_the_mobile_apps(self):
        # It asserted "the web and desktop apps send a working one" and told the
        # user to retry on the web. The web sends the same reference, and that
        # advice cannot fix a `sediment://` reference.
        assert "the web and desktop\n" not in SERVER
        assert "retry from\n                \"ChatGPT on the web" not in SERVER

    def test_offers_both_working_paths(self):
        # The card's Add media button calls back on ChatGPT (prd, 2026-10-08),
        # so it is a path again; the Media page still covers everything else.
        refusal = SERVER[SERVER.index("ChatGPT did not send a fetchable file reference") :][:700]
        assert "Add media" in refusal
        assert "Do NOT tell the user to click Add media" not in refusal
        assert "Media page" in refusal
        assert "list_media" in refusal and "attach_media" in refusal


class TestHandshakeNameSurvivesTheInstance:
    """Two calls in one conversation must not disagree about the host."""

    def test_resolves_through_a_durable_lookup(self):
        # `_CLIENT_NAME_CACHE` is per-pod and only `initialize` fills it, so a
        # `tools/call` on another Cloud Run instance saw None — which resolves
        # to "no UI". prd logged `client=None` for `attach_chatgpt_file` while
        # `get_post` six seconds later reported `hostSupportsUi: true`.
        assert "set_client_name(request_name or _handshake_client_name(client_id))" in MAIN
        assert "def _handshake_client_name(" in MAIN
        assert 'get_client(client_id) or {}).get("mcp_client_info_name")' in MAIN

    def test_persists_the_name_on_initialize(self):
        assert "set_client_info_name" in MAIN
        storage = (Path(__file__).resolve().parents[2] / "app" / "oauth" / "storage.py").read_text()
        assert "def set_client_info_name(" in storage
        assert '"mcp_client_info_name": name' in storage

    def test_does_not_fall_back_to_the_oauth_registration_name(self):
        # The trap. A call can carry OAuth name "Claude" with handshake name
        # "claude-code"; routing on the registration name would flip Claude Code
        # from no-UI to UI-capable and tell a terminal to press a button.
        fn = MAIN[MAIN.index("def _handshake_client_name(") :]
        fn = fn[: fn.index("\ndef ", 1)]
        # The CODE, not the docstring — which names it precisely to warn off it.
        body = fn[fn.index('"""', fn.index('"""') + 3) + 3 :]
        assert "_canonical_client_name" not in body

    def test_claude_code_stays_classified_as_no_ui(self):
        # The guard that makes the above true, whatever name resolution feeds it.
        assert '"claudecode"' in CONTEXT
        assert "_NOT_UI_NORMALIZED_SUBSTRINGS" in CONTEXT
        # ...and ChatGPT stays UI-capable, so the card still renders for it.
        assert re.search(r'"chatgpt",', CONTEXT)
