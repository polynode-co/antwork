"""Voice profile helpers used at the MCP response boundary.

Voice analysis is stored INLINE on social_accounts docs. The host LLM
produces the analysis itself (via `prepare_voice_analysis` →
`save_voice_analysis` in app.mcp.server); Antwork no longer runs Vertex
for this. The helpers here only reshape the stored blob for LLM
consumption — no Firestore writes live here.
"""

from __future__ import annotations

from typing import Any


def _flatten_bilingual(value: Any) -> Any:
    """Legacy reader: flatten a `{en, es}` payload down to its English variant.

    Voice analyses written before the 2026-05-14 single-locale switchover
    used `{"en": ..., "es": ...}` shapes for every field. The Vertex prompt
    now emits flat English-only JSON, but pre-existing Firestore docs still
    carry the bilingual shape until they're re-extracted (`get_voice_profile`
    with `refresh_if_stale=True`, or natural staleness after 30 days). This
    helper keeps MCP responses safe across the transition — once all
    profiles have re-extracted, it can be deleted.
    """
    if isinstance(value, dict):
        if "en" in value or "es" in value:
            return value.get("en") or value.get("es") or ""
    if isinstance(value, list):
        return [_flatten_bilingual(v) for v in value]
    return value


# Slim, drafting-relevant subset of the full voice analysis. The full blob
# has 10 fields × 2 locales (~2 KB per platform); this trimmed form is
# ~400 B and covers the questions the LLM actually answers while drafting:
# what tone, what structure, what emoji/hashtag policy, what example
# phrases to echo, and what to avoid (uniqueMannerisms doubles as a
# "signature" guide).
_VOICE_KEEP_FIELDS = (
    "toneDescriptors",
    "writingStyle",
    "emojiUsage",
    "hashtagStyle",
    "ctaPatterns",
    "examplePhrases",
    "uniqueMannerisms",
)


def slim_voice_analysis(voice_analysis: dict[str, Any] | None) -> dict[str, Any] | None:
    """Return a single-locale, top-N-fields slice of a voice analysis.

    Used at the MCP response boundary by `get_voice_profile` and
    `get_post_context`. Storage stays bilingual + full so the UI keeps
    working unchanged.
    """
    if not voice_analysis:
        return None
    slim: dict[str, Any] = {}
    for key in _VOICE_KEEP_FIELDS:
        if key in voice_analysis:
            slim[key] = _flatten_bilingual(voice_analysis[key])
    # Cap examplePhrases at 3 — more than that buys diminishing returns
    # and risks the LLM parroting them verbatim.
    phrases = slim.get("examplePhrases")
    if isinstance(phrases, list) and len(phrases) > 3:
        slim["examplePhrases"] = phrases[:3]
    return slim


