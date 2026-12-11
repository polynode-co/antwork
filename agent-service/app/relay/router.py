"""The consent page's self-hosted endpoints: connect an instance, disconnect one.

`POST /oauth/self-hosted` is the other way to answer a consent request: instead
of a signed-in Antwork user approving it, an instance URL and an API key minted
on that instance. Neither endpoint needs an Antwork account, so both are rate
limited per address and globally, and both answer only with what the caller
already knows (the key is the proof of ownership).
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app import analytics
from app.analytics import events
from app.mcp.rate_limit import SlidingWindowLimiter
from app.oauth.router import NO_STORE, _admit, _live_consent_request, _no_store, _with_query
from app.oauth.storage import issue_code_for_request
from app.relay import connections, instance, switch

logger = logging.getLogger(__name__)

router = APIRouter()

# Each connect makes one outbound call to a host the caller chose, so these are
# the ceilings on how fast anyone can make us knock on doors: a person
# connecting an instance needs a handful of tries at most. Per instance of this
# service, in memory (`app/mcp/rate_limit.py`).
_WINDOW_SECONDS = 600
_CONNECT_PER_ADDRESS = SlidingWindowLimiter(limit=10, window_seconds=_WINDOW_SECONDS)
_CONNECT_GLOBAL = SlidingWindowLimiter(limit=200, window_seconds=_WINDOW_SECONDS)
_DISCONNECT_PER_ADDRESS = SlidingWindowLimiter(limit=20, window_seconds=_WINDOW_SECONDS)
_DISCONNECT_GLOBAL = SlidingWindowLimiter(limit=400, window_seconds=_WINDOW_SECONDS)

# Connect failures have no connection to count against yet.
CONNECT_DISTINCT_ID = "selfhosted:connect"


def _limit_connect(request: Request) -> None:
    _admit(request, _CONNECT_PER_ADDRESS, _CONNECT_GLOBAL)


def _limit_disconnect(request: Request) -> None:
    _admit(request, _DISCONNECT_PER_ADDRESS, _DISCONNECT_GLOBAL)


def _refusal(error: instance.InstanceError, status_code: int = 400) -> HTTPException:
    return HTTPException(
        status_code,
        detail={
            "error": error.reason,
            "error_description": error.message(),
            "docs_url": instance.DOCS_URL,
        },
        headers=NO_STORE,
    )


def _checked_key(api_key: object) -> str:
    if not isinstance(api_key, str) or not connections.API_KEY_PATTERN.match(api_key.strip()):
        raise _refusal(instance.InstanceError("invalid_key"))
    return api_key.strip()


def _checked_endpoint(instance_url: object) -> str:
    try:
        return instance.normalize_instance_url(instance_url)
    except instance.InstanceError as exc:
        raise _refusal(exc) from exc


class ConnectRequest(BaseModel):
    request: str
    instance_url: str
    api_key: str


@router.post(
    "/oauth/self-hosted",
    dependencies=[Depends(_limit_connect), Depends(_no_store)],
)
async def connect_self_hosted(body: ConnectRequest) -> dict:
    """Answer a consent request with a self-hosted instance instead of a user.

    Checks the request is live, checks the instance with the key, seals the key,
    and mints the authorization code bound to the new connection. The code goes
    back only joined to the client's registered `redirect_uri`, as on Allow.
    """
    if not switch.enabled():
        # Refused before the request is read or the instance is called: with
        # the relay off this host forwards nowhere (`switch.py`).
        analytics.capture(
            distinct_id=CONNECT_DISTINCT_ID,
            event=events.SELF_HOSTED_RELAY_ERROR,
            properties={"stage": "connect", "reason": "relay_off"},
        )
        raise _refusal(instance.InstanceError("relay_off"), status_code=403)
    auth_req = _live_consent_request(body.request)
    api_key = _checked_key(body.api_key)
    endpoint = _checked_endpoint(body.instance_url)

    try:
        version = await instance.probe(endpoint, api_key)
    except instance.InstanceError as exc:
        # error-reporting: log-only — the person's instance or input, counted below.
        logger.info("[relay] connect refused: %s", exc.reason)
        analytics.capture(
            distinct_id=CONNECT_DISTINCT_ID,
            event=events.SELF_HOSTED_RELAY_ERROR,
            properties={"stage": "connect", "reason": exc.reason},
        )
        raise _refusal(exc) from exc

    try:
        connection_id = connections.create_connection(endpoint, api_key, version)
    except connections.SealingUnavailable as exc:
        logger.exception("[relay] no encryption key configured; cannot store a self-hosted key")
        raise _refusal(instance.InstanceError("unavailable"), status_code=503) from exc

    subject = connections.subject_for(connection_id)
    code = issue_code_for_request(body.request, subject)
    if not code:
        # The request expired or was decided while the instance answered: drop
        # the key we just stored, nothing will ever use it.
        connections.delete_connection(connection_id)
        raise HTTPException(
            400,
            detail={
                "error": "authorization_expired",
                "error_description": "Invalid or expired authorization request",
            },
            headers=NO_STORE,
        )

    analytics.capture(
        distinct_id=subject,
        event=events.SELF_HOSTED_RELAY_CONNECTED,
        properties={"instance_version": version, "client_id": auth_req.get("client_id")},
    )
    return {
        "redirect_uri": _with_query(
            auth_req["redirect_uri"], {"code": code, "state": auth_req.get("state", "")}
        )
    }


class DisconnectRequest(BaseModel):
    instance_url: str
    api_key: str


@router.post(
    "/oauth/self-hosted/disconnect",
    dependencies=[Depends(_limit_disconnect), Depends(_no_store)],
)
async def disconnect_self_hosted(body: DisconnectRequest) -> dict:
    """Delete every stored connection of this instance that uses this key.

    The key is the proof: whoever holds it could connect with it anyway. Its
    grants end with the connections (the relay answers 401, a refresh is
    refused). Makes no call to the instance, so it works on one that is down.
    """
    api_key = _checked_key(body.api_key)
    endpoint = _checked_endpoint(body.instance_url)
    deleted = connections.delete_connections_for_key(endpoint, api_key)
    for connection_id in deleted:
        analytics.capture(
            distinct_id=connections.subject_for(connection_id),
            event=events.SELF_HOSTED_RELAY_DISCONNECTED,
            properties={"via": "consent_page"},
        )
    return {"deleted": len(deleted)}
