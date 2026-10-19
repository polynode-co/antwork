"""`get_post_context` tells the model the account's daily cap before it drafts.

Every platform is capped per account per rolling 24 hours, higher on a paid
owner (`src/lib/posts/daily-cap.ts`). Without this the model learns the limit
only when a post past it is refused, after it has drafted the rest of a campaign.
"""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from unittest.mock import MagicMock, patch

from app.mcp import platform_rules, server

_CANONICAL = Path(__file__).resolve().parents[3] / "src/lib/platforms/common/platform-rules.json"


def _cap(account, used, tier="free"):
    with patch.object(server, "_published_last_24h", return_value=used):
        return asyncio.run(server._daily_cap_context(account, tier))


def test_caps_come_from_the_shared_rules_for_both_tiers():
    assert platform_rules.DAILY_POST_CAPS["free"]["x"] == 15
    assert platform_rules.DAILY_POST_CAPS["paid"]["x"] == 50
    if _CANONICAL.exists():
        assert platform_rules.DAILY_POST_CAPS == json.loads(_CANONICAL.read_text())["dailyPostCaps"]


def test_reports_limit_used_and_remaining():
    assert _cap({"id": "acc-x", "platform": "x"}, 12) == {
        "dailyPostCap": {"limit": 15, "windowHours": 24, "tier": "free", "publishedLast24h": 12, "remaining": 3}
    }


def test_paid_owner_gets_the_paid_limit():
    assert _cap({"id": "acc-t", "platform": "threads"}, 0, "paid")["dailyPostCap"]["limit"] == 150


def test_every_platform_is_capped():
    assert _cap({"id": "acc-li", "platform": "linkedin"}, 1)["dailyPostCap"]["limit"] == 25


def test_remaining_never_goes_negative():
    assert _cap({"id": "acc-x", "platform": "x"}, 20)["dailyPostCap"]["remaining"] == 0


def test_unreadable_count_still_states_the_limit():
    assert _cap({"id": "acc-x", "platform": "x"}, None) == {
        "dailyPostCap": {"limit": 15, "windowHours": 24, "tier": "free"}
    }


def test_unknown_platform_adds_nothing():
    with patch.object(server, "_published_last_24h") as count:
        assert asyncio.run(server._daily_cap_context({"id": "a", "platform": "myspace"}, "free")) == {}
    count.assert_not_called()


def _tier(doc):
    snap = MagicMock()
    snap.to_dict.return_value = doc
    db = MagicMock()
    db.collection.return_value.document.return_value.get.return_value = snap
    with patch("app.firestore.client.get_db", return_value=db):
        return server._cap_tier("u1")


def test_tier_matches_cap_tier_from_user():
    assert _tier({"accountSubscriptionId": "sub_1"}) == "paid"
    assert _tier({"accountAllowance": None}) == "paid"
    assert _tier({"accountAllowance": 5, "plan": "free"}) == "free"
    assert _tier({}) == "free"
    assert server._cap_tier(None) == "free"


def test_pro_and_trial_get_the_paid_tier():
    from datetime import datetime, timedelta, timezone

    future = datetime.now(timezone.utc) + timedelta(days=3)
    past = datetime.now(timezone.utc) - timedelta(days=1)
    assert _tier({"proSubscriptionId": "sub_1", "proStatus": "active"}) == "paid"
    assert _tier({"proTrialEndsAt": future}) == "paid"
    assert _tier({"proTrialEndsAt": past}) == "free"
    assert _tier({"proSubscriptionId": "sub_1", "proStatus": "canceled"}) == "free"
