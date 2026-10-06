"""Per-account "last used" post settings, read side.

The values of an account's last published post live on its `social_accounts`
doc as `postDefaults`, written by the Next.js publish route
(`src/lib/platforms/post-defaults.ts`, which owns the rationale). A new draft
starts from them wherever the model did not choose explicitly.

The keys MUST match `STICKY_POST_SETTINGS` there. TikTok is absent on purpose:
its guidelines forbid preselecting the audience or any interaction.
"""

from __future__ import annotations

from typing import Any

STICKY_POST_SETTINGS: dict[str, tuple[str, ...]] = {
    "pinterest": ("boardId",),
    "youtube": ("privacyStatus", "categoryId", "madeForKids"),
}


def defaults_for(account: dict, already_set: dict[str, Any] | None) -> dict[str, Any]:
    """The remembered settings this draft should start with: only gaps."""
    keys = STICKY_POST_SETTINGS.get((account.get("platform") or "").lower())
    remembered = account.get("postDefaults")
    if not keys or not isinstance(remembered, dict):
        return {}
    already_set = already_set or {}
    out: dict[str, Any] = {}
    for key in keys:
        value = remembered.get(key)
        if key in already_set or value is None or value == "":
            continue
        if isinstance(value, (str, bool)):
            out[key] = value
    return out
