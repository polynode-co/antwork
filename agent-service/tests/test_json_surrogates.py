"""A lone surrogate escape (half an emoji) no longer makes the SDK refuse a call."""

import json

import pydantic_core

from app.analytics import mcp_results
from app.json_surrogates import mend_lone_surrogates


def _body(text_escape: str) -> bytes:
    return (
        '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"create_post",'
        '"arguments":{"text":"cold room ' + text_escape + ' done"}}}'
    ).encode()


def test_a_lone_surrogate_becomes_a_replacement_character():
    body = _body("\\ud83e")
    mended = mend_lone_surrogates(body, json.loads(body))
    parsed = pydantic_core.from_json(mended)
    assert parsed["params"]["arguments"]["text"] == "cold room � done"
    assert parsed["params"]["name"] == "create_post"


def test_a_valid_pair_and_plain_bodies_are_left_alone():
    pair = _body("\\ud83e\\udd76")
    assert mend_lone_surrogates(pair, json.loads(pair)) is pair
    plain = _body("❄️")
    assert mend_lone_surrogates(plain, json.loads(plain)) is plain
    assert mend_lone_surrogates(b"not json \\ud83e", None) == b"not json \\ud83e"


def test_a_transport_refusal_keeps_the_sdk_reason():
    body = json.dumps({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error: unexpected end of hex escape"}}).encode()
    outcome = mcp_results.read_tool_outcome(400, "application/json", body)
    assert outcome.kind == "transport" and outcome.code == "400"
    assert outcome.message == "HTTP 400: Parse error: unexpected end of hex escape"
    assert mcp_results.read_tool_outcome(502, "text/html", b"<html>").message == "HTTP 502"
