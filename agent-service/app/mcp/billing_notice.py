"""`billingNotice`: a failed renewal, said where an MCP-only user will see it.

While the workspace owner's paid plan is past due and inside its grace
(`src/lib/billing/past-due.ts`), every workspace-scoped result carries one
`billingNotice`: the card payment failed, the plan holds until the grace end
(on the owner's clock, as the failed-payment email says it), and, for the
owner, `updateCardUrl`. Past the grace, unpaid, it says the accounts above Free's
are paused (`accounts_paused`); for a few days after, that the payment went
through (`payment_recovered`, only after a pause) or that Stripe ended the
plan (`plan_ended`). Someone who uses Antwork only through an AI assistant
never signs in on the web, so the email's old link to `/billing` was one they
could not use and the plan lapsed while they kept working.

`updateCardUrl` is the signed link `GET /api/billing/update-card` honours
(`src/lib/billing/card-update-token.ts`, the TypeScript twin of
`mint_card_update_token`): it opens Stripe's own page for that one customer,
the open invoice or the card form, with no Antwork sign-in. It names no
workspace and signs no one in. A member who is not the owner gets the notice
without the link: the card is the owner's.

The past-due state mirrors the web's (`pastDueBannerOf`): the plans model reads
`proStatus` / `proPastDueSince`, the old one `subscriptionStatus` /
`subscriptionPastDueSince`. Best-effort and concurrent with the other stamps:
a failed read leaves the result as it was.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import re
import time
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote
from zoneinfo import ZoneInfo

from app.firestore.client import get_db

logger = logging.getLogger(__name__)

_DOMAIN = "billing-card-update:"
_DAY_SECONDS = 86_400
#: Days the link outlives the grace end (`CARD_UPDATE_DAYS_AFTER_GRACE`): Stripe retries past the grace.
CARD_UPDATE_DAYS_AFTER_GRACE = 14
#: `PAID_PLAN_NAMES` (entitlements.ts).
_PLAN_NAMES = {"builder": "Pro", "business": "Business", "scale": "Scale", "agency": "Agency"}


def _grace_days() -> float:
    """`PAST_DUE_GRACE_DAYS`, 7 unless set: the same variable Next.js reads."""
    try:
        days = float(os.environ.get("PAST_DUE_GRACE_DAYS", ""))
    except ValueError:
        # error-reporting: log-only — an unset or malformed variable means
        # the default, as in Next.js.
        return 7
    return days if days >= 0 else 7


def _billing_off() -> bool:
    return bool(re.fullmatch(r"(1|true|yes)", os.environ.get("ANTWORK_BILLING_OFF", "").strip(), re.I))


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _millis(value: Any) -> int | None:
    """A stored time as epoch ms: a Firestore timestamp, datetime, number or ISO string."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return int(value)
    if isinstance(value, datetime):
        return int(value.timestamp() * 1000)
    if isinstance(value, str):
        try:
            return int(datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp() * 1000)
        except ValueError:
            # error-reporting: log-only — an unreadable stamp is treated as
            # none yet, like `millis` in past-due.ts.
            return None
    return None


def card_update_expiry(grace_end_ms: int | None, now_ms: int) -> int:
    """`cardUpdateExpiry`: two weeks past the grace end, at least a day from now (epoch s)."""
    now_s = now_ms // 1000
    end_s = now_s + int(_grace_days() * _DAY_SECONDS) if grace_end_ms is None else grace_end_ms // 1000
    return max(end_s + CARD_UPDATE_DAYS_AFTER_GRACE * _DAY_SECONDS, now_s + _DAY_SECONDS)


def mint_card_update_token(user_id: str, exp: int, secret: str | None = None) -> str | None:
    """The token `verifyCardUpdateToken` accepts, or None without a secret."""
    if secret is None:
        from app.config import MCP_CONNECT_SECRET

        secret = MCP_CONNECT_SECRET
    if not secret or not user_id:
        return None
    payload_b64 = _b64url(json.dumps({"uid": user_id, "exp": exp}, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(secret.encode("utf-8"), (_DOMAIN + payload_b64).encode("ascii"), hashlib.sha256).digest()
    return f"{payload_b64}.{_b64url(sig)}"


def card_update_url(user_id: str, grace_end_ms: int | None, now_ms: int, secret: str | None = None) -> str | None:
    token = mint_card_update_token(user_id, card_update_expiry(grace_end_ms, now_ms), secret)
    if not token:
        return None
    from app.config import NEXTJS_PUBLIC_URL

    return f"{NEXTJS_PUBLIC_URL.rstrip('/')}/api/billing/update-card?t={quote(token, safe='')}"


def past_due_state(user: dict[str, Any], now_ms: int) -> dict[str, Any] | None:
    """The failed plan and its grace end while inside the grace, else None.

    `graceEndMs` is None for a past-due subscription not stamped yet: inside
    its grace, end unknown (the stamp lands with the next sync).
    """
    sub = user.get("proSubscriptionId")
    if isinstance(sub, str) and sub:
        # A plan subscription (`paidPlanOf`): its own status and stamp.
        if user.get("proStatus") != "past_due":
            return None
        plan = user.get("proPlan")
        name = _PLAN_NAMES.get(plan if isinstance(plan, str) else "", "Business")
        since = user.get("proPastDueSince")
    else:
        if (
            user.get("billingModel") == "plans"
            or user.get("subscriptionStatus") != "past_due"
            or user.get("plan") == "free"
        ):
            return None
        name = "Pro"
        since = user.get("subscriptionPastDueSince")
    start = _millis(since)
    end = None if start is None else start + int(_grace_days() * _DAY_SECONDS * 1000)
    if end is not None and now_ms >= end:
        # The grace ended unpaid: the accounts above Free's are paused
        # (`past-due-sweep.ts`) while Stripe keeps retrying.
        return {"planName": name, "graceEndMs": end, "paused": True}
    return {"planName": name, "graceEndMs": end}


#: How long the notice of a recovery after a pause, or of a plan Stripe ended, stays on.
RECOVERED_NOTICE_DAYS = 3
ENDED_NOTICE_DAYS = 7


def after_state(user: dict[str, Any], now_ms: int) -> dict[str, Any] | None:
    """What followed a pause: paid again (`pastDueRecoveredAt`), or ended by Stripe (`proPlanEndedUnpaidAt`)."""
    plan = user.get("proPlan")
    name = _PLAN_NAMES.get(plan if isinstance(plan, str) else "", "Business")
    status = user.get("proStatus")
    recovered = _millis(user.get("pastDueRecoveredAt"))
    if (
        recovered is not None
        and status in ("active", "trialing")
        and now_ms - recovered < RECOVERED_NOTICE_DAYS * _DAY_SECONDS * 1000
    ):
        return {"planName": name, "status": "payment_recovered"}
    ended = _millis(user.get("proPlanEndedUnpaidAt"))
    if (
        ended is not None
        and status not in ("active", "trialing", "past_due")
        and now_ms - ended < ENDED_NOTICE_DAYS * _DAY_SECONDS * 1000
    ):
        return {"planName": name, "status": "plan_ended"}
    return None


def _valid_zone(tz: Any) -> str | None:
    if not isinstance(tz, str) or not tz:
        return None
    try:
        ZoneInfo(tz)
    except Exception:
        # error-reporting: log-only — a stored zone name we cannot read; the
        # next candidate (or UTC) is used.
        return None
    return tz


def _owner_zone(user: dict[str, Any], workspace: dict[str, Any] | None) -> str:
    """`userTimeZone`'s order: the user's own zone, then a workspace's posting zone, else UTC."""
    tz = _valid_zone(user.get("timeZone"))
    if tz:
        return tz
    schedule = ((workspace or {}).get("settings") or {}).get("defaultPostingSchedule") or {}
    return _valid_zone(schedule.get("timezone")) or "UTC"


def _zone_city(tz: str) -> str:
    return "UTC" if tz in ("UTC", "Etc/UTC") else tz.split("/")[-1].replace("_", " ")


def local_moment(ms: int, tz: str, now_ms: int) -> tuple[str, str]:
    """("December 17", "December 17 at 10:00 (Madrid time)") on `tz`'s clock, like the email."""
    zone = ZoneInfo(tz)
    at = datetime.fromtimestamp(ms / 1000, zone)
    day = f"{at.strftime('%B')} {at.day}"
    if at.year != datetime.fromtimestamp(now_ms / 1000, zone).year:
        day += f", {at.year}"
    return day, f"{day} at {at:%H:%M} ({_zone_city(tz)} time)"


def build_notice(
    user: dict[str, Any],
    *,
    owner_id: str,
    caller_id: str,
    now_ms: int,
    workspace: dict[str, Any] | None = None,
    secret: str | None = None,
) -> dict[str, Any] | None:
    """The notice for the owner's user document, or None when nothing is past due."""
    if _billing_off():
        return None
    state = past_due_state(user, now_ms)
    is_owner = owner_id == caller_id
    if state is None:
        after = after_state(user, now_ms)
        return None if after is None else _after_notice(after, is_owner)
    plan = state["planName"]
    end = state["graceEndMs"]
    if state.get("paused"):
        return _paused_notice(plan, owner_id, is_owner, now_ms, secret, end)
    notice: dict[str, Any] = {"status": "payment_failed", "plan": plan, "isOwner": is_owner}
    if end is not None:
        tz = _owner_zone(user, workspace)
        day, moment = local_moment(end, tz, now_ms)
        notice["accessEndsAt"] = datetime.fromtimestamp(end / 1000, timezone.utc).isoformat()
        notice["accessEndsOn"] = day
        notice["timeZone"] = tz
        until = f"until {moment}"
    else:
        until = "for a few more days"
    whose = "The card payment for this Antwork" if is_owner else "The workspace owner's card payment for the Antwork"
    message = (
        f"{whose} {plan} plan failed. {plan} stays on {until}; after that the "
        f"account moves to Free until it is paid, and nothing is deleted."
    )
    if is_owner:
        url = card_update_url(owner_id, end, now_ms, secret)
        if url:
            notice["updateCardUrl"] = url
            message += " updateCardUrl opens Stripe's page to update the card, with no Antwork sign-in."
    else:
        message += " Only the owner can update the card, from the payment email or Plan & billing."
    notice["message"] = message
    return notice


def _paused_notice(
    plan: str, owner_id: str, is_owner: bool, now_ms: int, secret: str | None, grace_end: int | None
) -> dict[str, Any]:
    """The grace ended unpaid: accounts above Free's paused, Stripe still retrying."""
    whose = "this Antwork" if is_owner else "the workspace owner's Antwork"
    message = (
        f"The card payment for {whose} {plan} plan is still failing, so the account is on Free's limits: "
        f"the accounts above Free's are paused and the posts scheduled on them are saved as drafts. "
        f"Nothing is deleted. Stripe keeps retrying the card; once it is paid, {plan} comes back, the accounts "
        f"unpause and drafts whose time is still ahead go back on the schedule."
    )
    notice: dict[str, Any] = {"status": "accounts_paused", "plan": plan, "isOwner": is_owner}
    if is_owner:
        url = card_update_url(owner_id, grace_end, now_ms, secret)
        if url:
            notice["updateCardUrl"] = url
            message += " updateCardUrl opens Stripe's page to update the card, with no Antwork sign-in."
    else:
        message += " Only the owner can update the card, from the payment email or Plan & billing."
    notice["message"] = message
    return notice


def _after_notice(after: dict[str, Any], is_owner: bool) -> dict[str, Any]:
    """Paid again after the pause, or the plan ended: said for a few days, with no link."""
    plan = after["planName"]
    if after["status"] == "payment_recovered":
        message = (
            f"The {plan} payment went through and the paused accounts are active again. Posts saved as drafts "
            f"whose time is still ahead are back on the schedule; any whose time passed while paused are still "
            f"drafts to reschedule."
        )
    else:
        message = (
            f"The {plan} plan ended: Stripe could not collect the payment after several tries and cancelled it, "
            f"so the account is on Free. The accounts above Free's stay paused with their scheduled posts saved "
            f"as drafts; nothing is deleted, and choosing a plan again in Plan & billing brings them back."
        )
    notice = {"status": after["status"], "plan": plan, "isOwner": is_owner, "message": message}
    if after["status"] == "payment_recovered":
        notice["postsUrl"] = f"{_public_url()}/home?to=posts"
        notice["message"] += " postsUrl opens the posts, where the drafts are."
    else:
        notice["billingUrl"] = f"{_public_url()}/billing"
        notice["message"] += " billingUrl opens Plan & billing, where a plan is chosen again."
    return notice


def _public_url() -> str:
    from app.config import NEXTJS_PUBLIC_URL

    return NEXTJS_PUBLIC_URL.rstrip("/")


def _read_owner(owner_id: str) -> tuple[dict[str, Any], dict[str, Any] | None]:
    db = get_db()
    snap = db.collection("users").document(owner_id).get()
    user = (snap.to_dict() or {}) if snap.exists else {}
    workspace = None
    # The zone fallback costs a read only for a past-due owner with no zone of their own.
    if past_due_state(user, int(time.time() * 1000)) and not _valid_zone(user.get("timeZone")):
        wid = user.get("defaultWorkspaceId")
        if isinstance(wid, str) and wid:
            ws = db.collection("workspaces").document(wid).get()
            workspace = (ws.to_dict() or {}) if ws.exists else None
    return user, workspace


async def billing_notice(wid: str) -> dict[str, Any] | None:
    """`billingNotice` for workspace `wid`'s owner, or None. Never raises."""
    if _billing_off():
        return None
    from app.mcp.context import get_user_id, get_user_workspaces

    try:
        caller = get_user_id()
        owner = next((w.get("ownerId") for w in await get_user_workspaces() if w.get("id") == wid), None)
        if not isinstance(owner, str) or not owner:
            return None
        user, workspace = await asyncio.to_thread(_read_owner, owner)
        return build_notice(
            user, owner_id=owner, caller_id=caller, now_ms=int(time.time() * 1000), workspace=workspace
        )
    except Exception as e:
        # error-reporting: log-only — a courtesy on a result that is complete
        # without it; the email and the web banner still say it.
        logger.warning("[MCP billing_notice] read failed: %s", e)
        return None
