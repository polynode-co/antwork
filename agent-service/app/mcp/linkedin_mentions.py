"""LinkedIn company tags (and Instagram people tags) for MCP drafting.

LinkedIn links a mention only when the post carries the Page's organization
URN and the linked text is the Page's exact registered name ("Acme Inc.", not
"Acme"). A model knows neither, so a tag may name the Page the way a person
would, by its URL, and this module turns it into what the publisher needs:

    {"company": "https://www.linkedin.com/company/acme"}
    -> {"username": "Acme Inc.", "handle": "acme", "platformId":
        "urn:li:organization:123", "platform": "linkedin", "type": "mention"}

The lookup is the Next.js app's (`nextjs_client.find_linkedin_company`), the
same one the composer's @ box uses. The text must say `@Acme Inc.` or
`@acme` where the link goes; the publisher rewrites it to the exact name and
drops the `@` (src/lib/platforms/linkedin/mentions.ts).

People cannot be looked up (LinkedIn has no public member search), so a
person tag passes through only as given.
"""

from __future__ import annotations

import asyncio
import logging
import re
from typing import Any

from app.mcp import nextjs_client

logger = logging.getLogger(__name__)

_ORG_URN = re.compile(r"^urn:li:organization:\d+$")


def _company_ref(tag: dict) -> str | None:
    """What to look up for this tag, or None when it is not a company tag."""
    company = tag.get("company")
    if isinstance(company, str) and company.strip():
        return company.strip()
    platform_id = tag.get("platformId") or tag.get("platform_id")
    if isinstance(platform_id, str) and _ORG_URN.match(platform_id.strip()):
        return platform_id.strip()
    return None


_IG_USERNAME = re.compile(r"^[a-z0-9._]{1,30}$")


def _instagram_tag(tag: dict) -> dict | None:
    """An Instagram people tag with its username normalized, or None when invalid.

    Same rule as src/lib/platforms/instagram/user-tags.ts.
    """
    username = str(tag.get("username") or "").strip().lstrip("@").lower()
    if not _IG_USERNAME.match(username):
        return None
    out: dict[str, Any] = {"username": username, "platform": "instagram", "type": "photo_tag"}
    for key in ("x", "y"):
        value = tag.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            out[key] = min(1.0, max(0.0, float(value)))
    index = tag.get("mediaIndex", tag.get("media_index"))
    if isinstance(index, int) and not isinstance(index, bool) and index > 0:
        out["mediaIndex"] = index
    return out


def _mentioned(text: str, *aliases: str | None) -> bool:
    for alias in aliases:
        if alias and re.search(rf"(?<![\w])@{re.escape(alias)}(?![\w-])", text, flags=re.IGNORECASE):
            return True
    return False


async def resolve_user_tags(
    workspace_id: str,
    account_id: str,
    platform: str,
    text: str,
    user_tags: list[dict] | None,
) -> dict[str, Any]:
    """`{"userTags": [...]}` ready to store, or an `{"error": ...}` payload.

    Only company tags on a LinkedIn account are touched; every other tag is
    returned as given.
    """
    if not user_tags:
        return {"userTags": user_tags}

    resolved: list[dict] = []
    for tag in user_tags:
        if not isinstance(tag, dict):
            continue
        if tag.get("type") == "photo_tag":
            ig = _instagram_tag(tag)
            if ig is None:
                return {
                    "error": "invalid_instagram_tag",
                    "message": f"{tag.get('username')!r} is not an Instagram username "
                    "(letters, numbers, . and _, up to 30).",
                }
            resolved.append(ig)
            continue
        ref = _company_ref(tag)
        if ref is None:
            resolved.append(tag)
            continue
        if tag.get("platform") not in (None, "", "linkedin"):
            resolved.append(tag)
            continue
        if platform != "linkedin":
            return {
                "error": "linkedin_company_wrong_platform",
                "message": "Company tags only apply to a LinkedIn account; this draft is for "
                f"{platform}. Use an @handle in the text instead.",
            }

        try:
            data = await asyncio.to_thread(nextjs_client.find_linkedin_company, workspace_id, account_id, ref)
        except nextjs_client.InternalRefusal as refusal:
            # error-reporting: log-only — LinkedIn not knowing the Page, or
            # refusing the token, is the answer relayed to the model.
            payload = refusal.payload
            return {
                "error": payload.get("error") or "linkedin_company_lookup_failed",
                "message": f"{ref}: " + (payload.get("message") or "the LinkedIn Page could not be found."),
                **({"reconnect": True} if payload.get("reconnect") else {}),
            }
        except Exception:
            # The agent -> Next.js internal boundary is ours.
            logger.exception("[linkedin_mentions] internal company lookup failed")
            return {
                "error": "linkedin_company_lookup_failed",
                "message": "The LinkedIn Page could not be looked up right now.",
            }

        company = data.get("company") if isinstance(data, dict) else None
        if not isinstance(company, dict) or not company.get("urn") or not company.get("name"):
            logger.error("[linkedin_mentions] lookup returned no company: %r", data)
            return {
                "error": "linkedin_company_lookup_failed",
                "message": "The LinkedIn Page could not be looked up right now.",
            }

        name = company["name"]
        vanity = company.get("vanityName")
        if not _mentioned(text, name, vanity, tag.get("username")):
            return {
                "error": "linkedin_company_not_in_text",
                "message": f'Tagging "{name}" needs "@{name}" in the text where the link '
                "should go. Add it and call again with the same user_tags.",
            }
        # The model's own spelling ("@Acme") still links when it is the one in
        # the text: kept as the handle the publisher also matches.
        typed = tag.get("username")
        handle = vanity
        if isinstance(typed, str) and typed.strip() and not _mentioned(text, name, vanity):
            handle = typed.strip()
        resolved.append(
            {
                "username": name,
                **({"handle": handle} if handle else {}),
                "platformId": company["urn"],
                "platform": "linkedin",
                "type": "mention",
            }
        )
    return {"userTags": resolved}
