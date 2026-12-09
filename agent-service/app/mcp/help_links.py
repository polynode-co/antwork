"""`helpUrl` on the answers a person has to act on: the troubleshooting section that explains it.

An AI relays a refusal in its own words, and the user then has nothing to read
or share. Where the answer is one the user acts on (a plan limit, a reconnect,
a TikTok choice, a media link Antwork could not download, a failed post), the
tool result carries `helpUrl`: the section of https://antwork.io/docs/troubleshooting
that says what the user sees, why, and what to do. Additive, so no client that
ignores it changes.

Added once, in the tool wrapper (`_reporting_wrapper` in `server.py`), from the
result's code or message, rather than in each tool. The sections are the
`id`s in `docsTroubleshooting.<page>.sections` (`src/messages/en.json`); the
REST API's table is `API_ERROR_HELP` in `src/lib/troubleshooting-links.ts`,
and `tests/mcp/test_help_links.py` holds the two to the anchors that exist.
"""

from __future__ import annotations

import logging
from typing import Any

logger = logging.getLogger(__name__)

DOCS ="https://antwork.io/docs"
TROUBLESHOOTING = f"{DOCS}/troubleshooting"

#: A refusal code (`error` or `code` on the result) and its section.
CODE_HELP: dict[str, str] = {
    "post_quota_exceeded": f"{TROUBLESHOOTING}/plan-limits#posts",
    "quota_exceeded": f"{TROUBLESHOOTING}/plan-limits#posts",
    "social_account_limit_reached": f"{TROUBLESHOOTING}/plan-limits#accounts",
    "account_limit_reached": f"{TROUBLESHOOTING}/plan-limits#accounts",
    "daily_cap_reached": f"{TROUBLESHOOTING}/plan-limits#daily",
    "schedule_queue_full": f"{TROUBLESHOOTING}/plan-limits#queue",
    "posting_too_close": f"{TROUBLESHOOTING}/plan-limits#spacing",
    "duplicate_post": f"{TROUBLESHOOTING}/plan-limits#spacing",
    "schedule_in_past": f"{TROUBLESHOOTING}/plan-limits#schedule-window",
    "schedule_too_far": f"{TROUBLESHOOTING}/plan-limits#schedule-window",
    "analytics_requires_upgrade": f"{TROUBLESHOOTING}/plan-limits#analytics",
    "storage_limit_reached": f"{TROUBLESHOOTING}/plan-limits#storage",
    "x_link_requires_paid": f"{TROUBLESHOOTING}/post-failed#x-links",
    "x_link_credits_needed": f"{TROUBLESHOOTING}/post-failed#x-links",
    "x_fair_use_reached": f"{TROUBLESHOOTING}/post-failed#x-links",
    "tiktok_choices_needed": f"{TROUBLESHOOTING}/post-failed#tiktok",
    "tiktok_privacy_required": f"{TROUBLESHOOTING}/post-failed#tiktok",
    "media_required": f"{TROUBLESHOOTING}/media#required",
    "awaiting_media": f"{TROUBLESHOOTING}/media#upload-never-arrived",
    "too_large": f"{TROUBLESHOOTING}/media#too-large",
    "account_needs_reconnect": f"{TROUBLESHOOTING}/account-disconnected#reconnect",
    "reconnect_required": f"{TROUBLESHOOTING}/account-disconnected#reconnect",
    "reconnect_for_comments": f"{TROUBLESHOOTING}/comments#reconnect",
    "comments_requires_upgrade": f"{TROUBLESHOOTING}/comments#plan",
    "post_replaced": f"{DOCS}/mcp/troubleshooting#post-not-found",
}

#: The start of a refusal message with no code of its own, and its section.
MESSAGE_HELP: tuple[tuple[str, str], ...] = (
    ("The host refused the download", f"{TROUBLESHOOTING}/media#login"),
    ("That link is a web page", f"{TROUBLESHOOTING}/media#page"),
    ("ChatGPT did not send a fetchable file reference", f"{TROUBLESHOOTING}/media#chatgpt-file"),
    ("Google did not hand over", f"{TROUBLESHOOTING}/media#google-drive"),
    ("The file is too large", f"{TROUBLESHOOTING}/media#too-large"),
    ("The link downloaded, but the file is not a supported type", f"{TROUBLESHOOTING}/media#unsupported"),
    ("The host says the file does not exist", f"{TROUBLESHOOTING}/media#not-found"),
    ("Post not found", f"{DOCS}/mcp/troubleshooting#post-not-found"),
    ("Workspace not found or access denied", f"{DOCS}/mcp/troubleshooting#post-not-found"),
    ("Reconnect this account to let Antwork read and reply to its comments", f"{TROUBLESHOOTING}/comments#reconnect"),
)

#: `comments_unsupported`'s `reason` and its section.
COMMENTS_REASON_HELP: dict[str, str] = {
    "no_comments_api": f"{TROUBLESHOOTING}/comments#no-api",
    "discord_webhook": f"{TROUBLESHOOTING}/comments#no-api",
    "telegram_bot": f"{TROUBLESHOOTING}/comments#no-api",
    "linkedin_personal": f"{TROUBLESHOOTING}/comments#linkedin-personal",
    "story": f"{TROUBLESHOOTING}/comments#story",
}

#: Platforms with their own section on the post-failed page.
_POST_FAILED_SECTIONS = frozenset(
    {"instagram", "tiktok", "x", "youtube", "facebook", "pinterest", "linkedin", "threads"}
)

#: Platforms with their own section on the account-disconnected page.
_RECONNECT_SECTIONS = {
    "x": "x",
    "twitter": "x",
    "youtube": "youtube",
    "tiktok": "tiktok",
    "linkedin": "linkedin",
    "facebook": "facebook",
    "pinterest": "pinterest",
    "threads": "pinterest",
}


def post_failure_help(platform: str | None, error: str | None, advice: str | None) -> str:
    """The section for a failed post, from its platform, the platform's error and Antwork's advice.

    The same choices as `postFailureHelpPath` in `src/lib/troubleshooting-links.ts`,
    by the wording the publish route stores.
    """
    p = "x" if platform == "twitter" else (platform or "")
    text = f"{error or ''} {advice or ''}".lower()
    page = f"{TROUBLESHOOTING}/post-failed"
    if p == "youtube" and ("upload allowance for antwork" in text or "quota exceeded for quota metric 'video uploads'" in text):
        return f"{page}#youtube-allowance"
    if p == "x" and ("x posting limit for this month" in text or "spend cap" in text):
        return f"{page}#x-monthly-limit"
    if "reconnect" in text and "will not help" not in text and "won't help" not in text:
        if p == "instagram":
            return f"{TROUBLESHOOTING}/instagram-disconnected"
        return f"{TROUBLESHOOTING}/account-disconnected#{_RECONNECT_SECTIONS.get(p, 'reconnect')}"
    if "retried automatically" in text or "fetch failed" in text or "servers are experiencing" in text:
        return f"{page}#temporary"
    return f"{page}#{p if p in _POST_FAILED_SECTIONS else 'other-networks'}"


def _help_for(entry: dict[str, Any]) -> str | None:
    """The section for one refusal or failed-post entry, or None."""
    for key in ("error", "code"):
        value = entry.get(key)
        if isinstance(value, str) and value in CODE_HELP:
            return CODE_HELP[value]
    if entry.get("error") == "comments_unsupported" or entry.get("code") == "comments_unsupported":
        return COMMENTS_REASON_HELP.get(str(entry.get("reason") or ""), f"{TROUBLESHOOTING}/comments#not-yet")
    message = entry.get("error") if isinstance(entry.get("error"), str) else entry.get("message")
    if isinstance(message, str):
        for prefix, url in MESSAGE_HELP:
            if message.startswith(prefix):
                return url
    # A failed post (`recentFailures`, list_posts(attention=true)'s `failed`): it carries its advice.
    if isinstance(entry.get("advice"), str) and isinstance(entry.get("platform"), str):
        return post_failure_help(entry["platform"], entry.get("error") if isinstance(entry.get("error"), str) else None, entry["advice"])
    return None


def _attach(entry: dict[str, Any]) -> None:
    if "helpUrl" in entry:
        return
    url = _help_for(entry)
    if url:
        entry["helpUrl"] = url


def attach(result: Any) -> Any:
    """Add `helpUrl` to the result and to its refusal rows, in place. Never raises.

    Looks at the result itself and one level of lists inside it (a batch's
    per-post rows, `recentFailures`), which is where every refusal sits.
    """
    if not isinstance(result, dict):
        return result
    try:
        _attach(result)
        for value in result.values():
            if isinstance(value, list):
                for row in value:
                    if isinstance(row, dict):
                        _attach(row)
    except Exception as e:  # noqa: BLE001
        # error-reporting: log-only — a link is a courtesy; the answer goes out without it.
        logger.warning("[MCP help_links] skipped: %s", e)
    return result
