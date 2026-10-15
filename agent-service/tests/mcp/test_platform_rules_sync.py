"""The agent-service copy of the platform rules must match the canonical file.

This is the whole point of the shared-source change, so it is worth being
explicit about what it protects against. The two services deploy from two Cloud
Build triggers partitioned by path (`terraform/app/build.tf`): the agent fires
on `agent-service/**`, the app explicitly ignores it. So a canonical file in
`src/` cannot simply be read by the agent — it is neither in that image's Docker
build context nor able to trigger its rebuild. The rules are therefore copied
into `agent-service/app/mcp/platform_rules.json` and committed.

A copy that nothing checks is just drift with extra steps. This test is the
check. It runs under `uv run pytest` in .github/workflows/verify.yml, which has
no `paths:` filter — so it also runs on a PR that touches only `src/`, which is
exactly the case where someone edits the rules and forgets to regenerate.

If this fails: `npm run platform-rules` and commit both files.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

_MIRROR = Path(__file__).resolve().parents[2] / "app" / "mcp" / "platform_rules.json"
_CANONICAL = (
    Path(__file__).resolve().parents[3]
    / "src"
    / "lib"
    / "platforms"
    / "common"
    / "platform-rules.json"
)


def _load(path: Path) -> dict:
    return json.loads(path.read_text())


class TestMirrorMatchesCanonical:
    def test_mirror_exists(self):
        assert _MIRROR.exists(), f"missing generated mirror at {_MIRROR}"

    @pytest.mark.skipif(
        not _CANONICAL.exists(),
        reason="canonical file is in the Next.js tree, absent from the agent Docker image",
    )
    def test_platforms_match(self):
        assert _load(_MIRROR)["platforms"] == _load(_CANONICAL)["platforms"], (
            "platform rules drifted from src/lib/platforms/common/platform-rules.json. "
            "Run `npm run platform-rules` and commit both files."
        )

    @pytest.mark.skipif(
        not _CANONICAL.exists(),
        reason="canonical file is in the Next.js tree, absent from the agent Docker image",
    )
    def test_text_limits_match(self):
        assert _load(_MIRROR)["textLimits"] == _load(_CANONICAL)["textLimits"], (
            "text limits drifted from src/lib/platforms/common/platform-rules.json. "
            "Run `npm run platform-rules` and commit both files."
        )

    @pytest.mark.skipif(
        not _CANONICAL.exists(),
        reason="canonical file is in the Next.js tree, absent from the agent Docker image",
    )
    def test_upload_limits_match(self):
        assert _load(_MIRROR)["uploadLimits"] == _load(_CANONICAL)["uploadLimits"], (
            "upload limits drifted from src/lib/platforms/common/platform-rules.json. "
            "Run `npm run platform-rules` and commit both files."
        )

    def test_mirror_is_marked_generated(self):
        # Someone editing the mirror directly is the other way this drifts, and
        # the only warning they get is this key.
        assert "GENERATED" in _load(_MIRROR)["_generated"]


class TestDerivationCoversEveryPlatform:
    """The rules are only useful if every platform survives the derivation."""

    def test_every_platform_derives(self):
        from app.mcp import platform_rules

        assert set(platform_rules.PLATFORM_MEDIA_RULES) == set(_load(_MIRROR)["platforms"])
        assert set(platform_rules.PLATFORM_CHAR_LIMITS) == set(_load(_MIRROR)["textLimits"])
        assert platform_rules.VALID_PLATFORMS == frozenset(_load(_MIRROR)["platforms"])

    def test_every_platform_has_a_display_name_and_supported_types(self):
        from app.mcp import platform_rules

        for name, rule in platform_rules.PLATFORM_MEDIA_RULES.items():
            assert rule["displayName"], name
            assert rule["supports"], name
            assert rule["requires"] in (None, "media", "video"), name
