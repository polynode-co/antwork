"""The connect token is minted in two languages and must be the same bytes.

`app/mcp/connect_token.py` signs MCP connect links; `mintConnectToken` in
`src/lib/mcp-connect-token.ts` signs the REST API's
(`GET /api/v1/workspaces/{id}/connect-urls`), and `verifyMcpConnectToken`
reads both. `tests/fixtures/connect_token_fixture.json` pins the tokens for a
fixed secret and clock: this test mints them in Python, and
`test/unit/connect-token-fixture.test.ts` mints and verifies the same cases in
TypeScript. A change to either signer that the other does not copy fails one
of the two.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.mcp import connect_token

FIXTURE = json.loads((Path(__file__).parent.parent / "fixtures" / "connect_token_fixture.json").read_text())


@pytest.mark.parametrize("case", FIXTURE["cases"], ids=lambda c: c["name"])
def test_python_mints_the_fixture_token(case, monkeypatch):
    monkeypatch.setattr(connect_token, "MCP_CONNECT_SECRET", FIXTURE["secret"])
    monkeypatch.setattr(connect_token.time, "time", lambda: FIXTURE["nowSeconds"] + 0.75)
    token = connect_token.mint_connect_token(case["uid"], case["wid"], ttl_seconds=case["ttlSeconds"])
    assert token == case["token"]
