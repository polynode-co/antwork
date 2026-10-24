"""A connect link outlives a detour but not the signed connect state.

The links, the platforms they cover and each platform's account requirement
come from `buildConnectLinks` (`src/lib/connections/connect-links.ts`), tested
in `test/unit/internal-connect-urls.test.ts` and `connect-links.test.ts`. The
token is still minted here too, for the reauth links.
"""

from __future__ import annotations

from app.mcp import connect_token


def test_connect_link_outlives_a_detour_but_not_the_signed_state():
    # Long enough to go switch an Instagram account to Professional and come
    # back; under the 30-minute signed connect state the callback verifies.
    assert 600 <= connect_token.SOCIAL_CONNECT_TTL < 30 * 60
