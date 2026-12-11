"""OAuth 2.1 endpoints: discovery, registration, authorization, token exchange, callback."""

from __future__ import annotations

import base64
import hashlib
import logging
import os
import secrets
from datetime import datetime, timezone
from typing import Any
from urllib.parse import unquote_plus, urlencode, urlparse

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel

from app import analytics
from app.analytics import events
from app.client_address import caller_ip
from app.config import AGENT_PUBLIC_URL
from app.firestore.client import get_firebase_user, verify_firebase_id_token
from app.firestore.users import (
    acquisition_person_properties,
    ai_client_acquisition,
    auth_method_for,
    claim_signup_event,
    ensure_user_profile,
    get_user_identity,
)
from app.mcp import nextjs_client
from app.mcp.rate_limit import SlidingWindowLimiter
from app.oauth.jwt_utils import ACCESS_TOKEN_TTL, create_access_token, verify_access_token
from app.oauth.provisioning import ensure_default_workspace
from app.oauth.redirect_uri import is_allowed_redirect_uri, redirect_display_host
from app.oauth.storage import (
    StorageUnavailable,
    consume_auth_request,
    create_auth_request,
    create_client,
    delete_consent_request,
    delete_unused_clients,
    get_client,
    get_consent_request,
    grant_id,
    has_live_grant,
    issue_code_for_request,
    mark_client_used,
    revoke_grant,
    revoke_refresh_token,
    rotate_refresh_token,
    store_refresh_token,
    verify_client_secret,
    verify_refresh_token_detailed,
)
from app.relay import connections as relay_connections
from app.relay import switch as relay_switch
from app.relay.connections import connection_id_of

logger = logging.getLogger(__name__)

router = APIRouter()


def _utcnow_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _get_base_url() -> str:
    return AGENT_PUBLIC_URL


def _get_nextjs_url() -> str:
    return os.environ.get("NEXTJS_PUBLIC_URL", "https://antwork.io")


# ---------------------------------------------------------------------------
# Discovery: GET /.well-known/oauth-authorization-server
# ---------------------------------------------------------------------------

@router.get("/.well-known/oauth-protected-resource")
@router.get("/.well-known/oauth-protected-resource/{path:path}")
async def oauth_protected_resource():
    """RFC 9728 protected resource metadata."""
    base = _get_base_url()
    return {
        "resource": f"{base}/mcp",
        "authorization_servers": [base],
        "scopes_supported": ["read", "write", "publish", "media"],
    }

@router.get("/.well-known/oauth-authorization-server")
async def oauth_discovery():
    """RFC 8414 authorization server metadata."""
    base = _get_base_url()
    return {
        "issuer": base,
        "authorization_endpoint": f"{base}/oauth/authorize",
        "token_endpoint": f"{base}/oauth/token",
        "registration_endpoint": f"{base}/oauth/register",
        # RFC 7009 — clients call this on logout / disconnect. Either token
        # ends the grant: an access token names its grant (`rt`).
        "revocation_endpoint": f"{base}/oauth/revoke",
        "revocation_endpoint_auth_methods_supported": ["none"],
        "scopes_supported": ["read", "write", "publish", "media"],
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
    }


# ---------------------------------------------------------------------------
# Rate limits on the two endpoints anyone can call
# ---------------------------------------------------------------------------

# Registration and /authorize need no credentials (MCP clients register
# themselves), and each call writes one Firestore document. These ceilings sit
# far above any real sign-in rate: a person connects an AI client once, and a
# hosted client (claude.ai, ChatGPT) registers from a few server addresses for
# all of its users, which is why the per-address limit is not tighter. The
# global limit bounds what a caller spread over many addresses can write.
#
# Per instance, in memory (`app/mcp/rate_limit.py`): Cloud Run may run several,
# so the effective ceiling is a multiple of these.
_RATE_WINDOW_SECONDS = 600
_REGISTER_PER_ADDRESS = SlidingWindowLimiter(limit=30, window_seconds=_RATE_WINDOW_SECONDS)
_REGISTER_GLOBAL = SlidingWindowLimiter(limit=300, window_seconds=_RATE_WINDOW_SECONDS)
_AUTHORIZE_PER_ADDRESS = SlidingWindowLimiter(limit=60, window_seconds=_RATE_WINDOW_SECONDS)
_AUTHORIZE_GLOBAL = SlidingWindowLimiter(limit=600, window_seconds=_RATE_WINDOW_SECONDS)
_GLOBAL_KEY = "*"


def _too_many(wait: float) -> HTTPException:
    return HTTPException(
        429,
        detail={
            "error": "temporarily_unavailable",
            "error_description": "Too many requests. Try again shortly.",
        },
        headers={"Retry-After": str(max(1, int(wait) + 1))},
    )


def _admit(request: Request, per_address: SlidingWindowLimiter, global_: SlidingWindowLimiter) -> None:
    """Count this call against both limits, or refuse it with a 429.

    A caller with no address is held to the global limit alone, never to a
    bucket shared with every other caller without one.
    """
    address = caller_ip(
        request.headers.get("x-forwarded-for"),
        request.client.host if request.client else None,
    )
    if address:
        wait = per_address.retry_after(address)
        if wait:
            raise _too_many(wait)
    wait = global_.retry_after(_GLOBAL_KEY)
    if wait:
        if address:
            # Refused calls do not use up the caller's own allowance.
            per_address.release(address)
        raise _too_many(wait)


def _limit_register(request: Request) -> None:
    _admit(request, _REGISTER_PER_ADDRESS, _REGISTER_GLOBAL)


def _limit_authorize(request: Request) -> None:
    _admit(request, _AUTHORIZE_PER_ADDRESS, _AUTHORIZE_GLOBAL)


# ---------------------------------------------------------------------------
# Dynamic Client Registration: POST /oauth/register
# ---------------------------------------------------------------------------

class RegisterRequest(BaseModel):
    client_name: str
    redirect_uris: list[str]
    # RFC 7591 optional metadata field. We render this on the consent screen
    # so users see the calling app's brand mark next to ours. Silently
    # dropped if not https — we don't want to error on legitimate clients
    # that pass an http logo, just refuse to embed it.
    logo_uri: str | None = None

@router.post("/oauth/register", dependencies=[Depends(_limit_register)])
async def oauth_register(body: RegisterRequest):
    """RFC 7591 dynamic client registration."""
    if not body.redirect_uris:
        raise HTTPException(400, "At least one redirect_uri is required")

    # Validate redirect URIs: https, loopback http, or a native app scheme.
    for uri in body.redirect_uris:
        if not is_allowed_redirect_uri(uri):
            raise HTTPException(
                400,
                detail={
                    "error": "invalid_redirect_uri",
                    "error_description": (
                        "redirect_uri must be https, http on a loopback host, or a native app scheme"
                    ),
                },
            )

    safe_logo_uri = _sanitize_logo_uri(body.logo_uri)
    client = create_client(body.client_name, body.redirect_uris, logo_uri=safe_logo_uri)
    try:
        delete_unused_clients()
    except Exception:
        # error-reporting: log-only — the clean-up is best-effort; the next
        # registration sweeps again, and expired clients are already refused.
        logger.warning("[oauth] unused-client sweep failed", exc_info=False)

    # RFC 7591 §3.2.1: the response returns the client_id *and* the registered
    # metadata. We used to return only client_id/client_name/redirect_uris, which
    # left `token_endpoint_auth_method` unstated — and its RFC 7591 default is
    # `client_secret_basic`. A strict client would then try to authenticate a
    # public, secretless client with HTTP Basic and fail at the token endpoint.
    # Echo what we actually support so there is nothing left to infer.
    client.update(
        {
            "token_endpoint_auth_method": "none",
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
        }
    )
    return client


def _sanitize_logo_uri(logo_uri: str | None) -> str | None:
    """Allow only https URLs as the consent-screen logo source.

    The consent page embeds this URL in an `<img>` tag — accepting anything
    other than https would let a malicious DCR client serve mixed-content,
    silently downgrade to http, or use data:/javascript: schemes.
    """
    if not logo_uri:
        return None
    parsed = urlparse(logo_uri)
    if parsed.scheme != "https" or not parsed.netloc:
        return None
    return logo_uri


# ---------------------------------------------------------------------------
# Authorization: GET /oauth/authorize
# ---------------------------------------------------------------------------

# Cursor's cloud agents sign in through this callback, and Grok Bot runs on
# them: in prd, desktop Cursor always registers `cursor://anysphere.cursor-mcp/`
# as well, while a Grok Bot connection (2026-10-24) registered this one alone
# and still called itself "Cursor". The registration cannot tell Grok Bot from
# Cursor's own cloud agents, so the consent screen names both rather than
# showing a Grok Bot user a "Let Cursor into Antwork" they never asked for.
# Must match CURSOR_CLOUD_CLIENT_NAME in src/lib/mcp-install.ts.
CURSOR_CLOUD_REDIRECT_URI = "https://www.cursor.com/agents/mcp/oauth/callback"
CURSOR_CLOUD_CLIENT_NAME = "Grok Bot or Cursor"


def _is_cursor_cloud(client_name: str | None, redirect_uri: str | None) -> bool:
    return client_name == "Cursor" and redirect_uri == CURSOR_CLOUD_REDIRECT_URI


def _consent_client_name(client_name: str | None, redirect_uri: str) -> str:
    """The app name the consent screen shows for this authorization."""
    if _is_cursor_cloud(client_name, redirect_uri):
        return CURSOR_CLOUD_CLIENT_NAME
    return client_name or "Unknown App"


SUPPORTED_LOCALES = ("en", "es")


def _request_locale(ui_locales: str | None, accept_language: str | None) -> str:
    """The signup's language: OAuth's `ui_locales` (space-separated, in order of
    preference), else the browser's Accept-Language (by q), else "en"."""
    for tag in (ui_locales or "").split():
        lang = tag.split("-")[0].split("_")[0].lower()
        if lang in SUPPORTED_LOCALES:
            return lang
    ranked: list[tuple[float, int, str]] = []
    for i, part in enumerate((accept_language or "").split(",")):
        tag, _, params = part.strip().partition(";")
        q = 1.0
        for param in params.split(";"):
            key, _, value = param.strip().partition("=")
            if key == "q":
                try:
                    q = float(value)
                except ValueError:
                    # error-reporting: log-only — a malformed weight is just unweighted.
                    q = 0.0
        lang = tag.split("-")[0].lower()
        if lang in SUPPORTED_LOCALES and q > 0:
            ranked.append((-q, i, lang))
    return min(ranked)[2] if ranked else "en"


@router.get("/oauth/authorize", dependencies=[Depends(_limit_authorize)])
async def oauth_authorize(
    client_id: str,
    redirect_uri: str,
    response_type: str = "code",
    scope: str = "read write",
    state: str = "",
    code_challenge: str = "",
    code_challenge_method: str = "S256",
    ui_locales: str = "",
    accept_language: str | None = Header(default=None),
):
    """Authorization endpoint — validates params and redirects to consent page."""
    # Validate response_type
    if response_type != "code":
        raise HTTPException(400, "Only response_type=code is supported")

    # Validate PKCE
    if not code_challenge:
        raise HTTPException(400, "code_challenge is required (PKCE)")
    if code_challenge_method != "S256":
        raise HTTPException(400, "Only S256 code_challenge_method is supported")

    # Validate client
    client = get_client(client_id)
    if not client:
        raise HTTPException(400, "Unknown client_id")

    # Validate redirect_uri
    if redirect_uri not in client.get("redirect_uris", []):
        raise HTTPException(400, "redirect_uri not registered for this client")
    # A client registered before the scheme rule existed is held to it here.
    if not is_allowed_redirect_uri(redirect_uri):
        raise HTTPException(400, "redirect_uri scheme is not allowed")

    # No authorization code exists until the user approves: the consent page
    # carries only this opaque request id, and reads what it shows from
    # GET /oauth/consent-request.
    request_id = secrets.token_urlsafe(32)
    create_auth_request(
        request_id=request_id,
        client_id=client_id,
        scope=scope,
        code_challenge=code_challenge,
        code_challenge_method=code_challenge_method,
        redirect_uri=redirect_uri,
        state=state,
        # The user's browser makes this request; the token exchange that reads
        # it back is the AI client's server, whose language is not theirs.
        locale=_request_locale(ui_locales, accept_language if isinstance(accept_language, str) else None),
    )

    consent_url = f"{_get_nextjs_url()}/oauth/consent"
    consent_params = {
        "request": request_id,
        # Signup attribution only (`signupAiClientFromUrl`, `signup-acquisition.ts`
        # read it off the landing URL). The page never shows it: what it shows
        # comes from GET /oauth/consent-request.
        "client_name": _consent_client_name(client.get("client_name"), redirect_uri),
    }
    return RedirectResponse(f"{consent_url}?{urlencode(consent_params)}", status_code=302)


def _expired_request() -> HTTPException:
    # A miss almost always means the 10-minute TTL elapsed while the user
    # signed in. The consent page dispatches on this exact shape to offer a
    # fresh start, and counts it as a product event rather than an $exception.
    return HTTPException(
        400,
        detail={
            "error": "authorization_expired",
            "error_description": "Invalid or expired authorization request",
        },
        headers=NO_STORE,
    )


# A consent request lives until it is decided, so no answer about one may be
# reused: a revisit served from the browser's cache showed an approved request
# as live, and its second Allow then failed as expired.
NO_STORE = {"Cache-Control": "no-store"}


def _no_store(response: Response) -> None:
    response.headers.update(NO_STORE)


def _live_consent_request(request_id: str) -> dict[str, Any]:
    """The pending request, refused if expired or if its redirect is not allowed."""
    auth_req = get_consent_request(request_id)
    if not auth_req:
        raise _expired_request()
    # Nothing below may hand the browser a URI it should not open.
    if not is_allowed_redirect_uri(auth_req.get("redirect_uri", "")):
        raise HTTPException(400, "redirect_uri scheme is not allowed", headers=NO_STORE)
    return auth_req


def _with_query(uri: str, params: dict[str, str]) -> str:
    return f"{uri}{'&' if '?' in uri else '?'}{urlencode(params)}"


# ---------------------------------------------------------------------------
# Consent request: GET /oauth/consent-request
# ---------------------------------------------------------------------------

@router.get("/oauth/consent-request", dependencies=[Depends(_no_store)])
async def oauth_consent_request(request: str):
    """What the consent page shows, read from the server rather than its URL.

    The client's name and logo come from its registration and the return host
    from the stored `redirect_uri`, so a crafted consent link cannot change who
    the page says is asking or where the user goes next.
    """
    auth_req = _live_consent_request(request)
    redirect_uri = auth_req["redirect_uri"]
    client = get_client(auth_req["client_id"]) or {}
    expires_at = auth_req.get("expires_at")
    return {
        "client_id": auth_req["client_id"],
        "client_name": _consent_client_name(client.get("client_name"), redirect_uri),
        # Re-validated in case the stored doc predates _sanitize_logo_uri.
        "client_logo": _sanitize_logo_uri(client.get("logo_uri")),
        "redirect_host": redirect_display_host(redirect_uri),
        "scope": auth_req.get("scope") or "read write",
        # Epoch seconds: the page swaps to the restart screen when it passes.
        "expires_at": int(expires_at.timestamp()) if isinstance(expires_at, datetime) else None,
        # Whether the page offers "Use my self-hosted Antwork" (`app/relay/switch.py`).
        "self_hosted_relay": relay_switch.enabled(),
    }


# ---------------------------------------------------------------------------
# Callback: POST /oauth/callback
# ---------------------------------------------------------------------------

class CallbackRequest(BaseModel):
    # The consent request id. `code` is the same id under its old name, sent
    # by a consent page loaded before the rename.
    request: str | None = None
    code: str | None = None
    action: str  # "approve" or "deny"
    user_id: str | None = None  # IGNORED — UID is taken from the verified ID token, not the body.

@router.post("/oauth/callback")
async def oauth_callback(body: CallbackRequest, authorization: str | None = Header(default=None)):
    """Called by Next.js consent page after user approves/denies.

    The consent page sends the signed-in user's Firebase ID token in the
    Authorization header. We verify it server-side and bind the verified UID to
    the authorization request — the body `user_id` is never trusted, otherwise a
    caller could approve a request on behalf of an arbitrary victim UID.

    The authorization code is minted only here, on approval, and only ever
    travels to the registered `redirect_uri`.
    """
    request_id = body.request or body.code or ""
    auth_req = _live_consent_request(request_id)
    redirect_uri = auth_req["redirect_uri"]

    if body.action == "deny":
        delete_consent_request(request_id)
        return {
            "redirect_uri": _with_query(redirect_uri, {
                "error": "access_denied",
                "error_description": "User denied the authorization request",
                "state": auth_req.get("state", ""),
            })
        }

    # Approve: authenticate the user from the verified Firebase ID token.
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Missing authentication token")
    id_token = authorization.split("Bearer ", 1)[1].strip()
    try:
        decoded = verify_firebase_id_token(id_token)
        verified_uid = decoded["uid"]
    except Exception:
        logger.warning("[oauth/callback] Firebase ID token verification failed")
        raise HTTPException(401, "Invalid authentication token")

    code = issue_code_for_request(request_id, verified_uid)
    if not code:
        # Expired between the read above and now, or already approved.
        raise _expired_request()

    return {"redirect_uri": _with_query(redirect_uri, {"code": code, "state": auth_req.get("state", "")})}


# ---------------------------------------------------------------------------
# Token: POST /oauth/token
# ---------------------------------------------------------------------------

class OAuthTokenError(HTTPException):
    """A token-endpoint refusal in the RFC 6749 §5.2 shape.

    FastAPI renders a plain HTTPException as `{"detail": ...}`, which carries no
    `error` code. A client cannot tell a dead grant from a transient fault in
    that body, so Codex kept retrying a refused refresh token for days
    (openai/codex#39054) instead of asking the user to sign in again.
    `invalid_grant` is the code clients act on.
    """

    def __init__(self, error: str, description: str, status_code: int = 400):
        super().__init__(status_code, description)
        self.error = error


class TokenRequest(BaseModel):
    grant_type: str
    code: str | None = None
    code_verifier: str | None = None
    redirect_uri: str | None = None
    client_id: str | None = None
    client_secret: str | None = None
    refresh_token: str | None = None


def _basic_credentials(request: Request) -> tuple[str | None, str | None]:
    """`client_id` and `client_secret` from an `Authorization: Basic` header.

    RFC 6749 §2.3.1: each half is form-urlencoded before the base64, so both
    are unquoted. Anything unparsable is treated as absent and left to the
    secret check, which refuses a confidential client that sent nothing usable.
    """
    header = request.headers.get("authorization", "")
    scheme, _, value = header.partition(" ")
    if scheme.lower() != "basic" or not value:
        return None, None
    try:
        decoded = base64.b64decode(value.strip()).decode()
    except Exception:
        # error-reporting: log-only — a malformed header is the caller's input.
        return None, None
    client_id, sep, secret = decoded.partition(":")
    if not sep:
        return None, None
    return unquote_plus(client_id) or None, unquote_plus(secret) or None


def _authenticate_client(client_id: str | None, secret: str | None) -> None:
    """Refuse a confidential client whose secret is missing or wrong.

    Every dynamically registered (MCP) client is public: PKCE is its proof and
    it has no secret, so nothing changes for them. A confidential client is one
    we registered by hand with a `client_secret_hash` (a partner app whose
    OAuth form always sends a secret).
    """
    if not client_id:
        return
    client = get_client(client_id)
    if not client or not client.get("client_secret_hash"):
        return
    if not secret or not verify_client_secret(client, secret):
        raise OAuthTokenError("invalid_client", "Client authentication failed", status_code=401)


@router.post("/oauth/token")
async def oauth_token(request: Request):
    """Token endpoint — accepts both form-urlencoded (OAuth standard) and JSON."""
    content_type = request.headers.get("content-type", "")

    if "application/x-www-form-urlencoded" in content_type:
        form = await request.form()
        body = TokenRequest(
            grant_type=form.get("grant_type", ""),
            code=form.get("code"),
            code_verifier=form.get("code_verifier"),
            redirect_uri=form.get("redirect_uri"),
            client_id=form.get("client_id"),
            client_secret=form.get("client_secret"),
            refresh_token=form.get("refresh_token"),
        )
    else:
        data = await request.json()
        body = TokenRequest(**data)

    basic_id, basic_secret = _basic_credentials(request)
    try:
        if basic_id:
            if body.client_id and body.client_id != basic_id:
                raise OAuthTokenError("invalid_client", "client_id does not match the Authorization header", status_code=401)
            body.client_id = basic_id
        if basic_secret and not body.client_secret:
            body.client_secret = basic_secret
        if body.grant_type == "authorization_code":
            return _handle_authorization_code(body)
        elif body.grant_type == "refresh_token":
            return _handle_refresh_token(body)
        else:
            raise OAuthTokenError("unsupported_grant_type", "Unsupported grant_type")
    except OAuthTokenError as exc:
        # error-reporting: log-only — a refused grant is an answer to the client;
        # the refresh path already counted it as `ai_client_reconnect_required`.
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": exc.error, "error_description": exc.detail},
            headers={"Cache-Control": "no-store"},
        )


def _handle_authorization_code(body: TokenRequest) -> dict:
    """Exchange authorization code + PKCE verifier for tokens."""
    if not body.code or not body.code_verifier or not body.client_id:
        raise HTTPException(400, "code, code_verifier, and client_id are required")

    # Consume the auth request (single use)
    auth_req = consume_auth_request(body.code)
    if not auth_req:
        raise HTTPException(400, "Invalid, expired, or already-used authorization code")

    # Validate client_id matches
    if auth_req["client_id"] != body.client_id:
        raise HTTPException(400, "client_id mismatch")

    _authenticate_client(body.client_id, body.client_secret)

    # Validate redirect_uri matches (if provided)
    if body.redirect_uri and body.redirect_uri != auth_req["redirect_uri"]:
        raise HTTPException(400, "redirect_uri mismatch")

    # Validate PKCE: SHA256(code_verifier) must match code_challenge
    verifier_hash = hashlib.sha256(body.code_verifier.encode()).digest()
    expected_challenge = base64.urlsafe_b64encode(verifier_hash).rstrip(b"=").decode()
    if expected_challenge != auth_req["code_challenge"]:
        raise HTTPException(400, "PKCE verification failed")

    user_id = auth_req["user_id"]
    scope = auth_req["scope"]

    # The registration was used, so it no longer expires (`UNUSED_CLIENT_TTL`).
    mark_client_used(body.client_id)

    # A self-hosted connection (`app/relay/`) has no Antwork account behind it:
    # no profile, workspace or signup to make, and its connect was already
    # counted as `self_hosted_relay_connected`. Just the tokens.
    if connection_id_of(user_id):
        refresh_token = secrets.token_urlsafe(48)
        access_token = create_access_token(user_id, scope, body.client_id, grant_id(refresh_token))
        store_refresh_token(refresh_token, user_id, body.client_id, scope)
        return {
            "access_token": access_token,
            "token_type": "Bearer",
            "expires_in": ACCESS_TOKEN_TTL,
            "refresh_token": refresh_token,
            "scope": scope,
        }

    # Ensure the user has a real profile (email/displayName) before they start
    # issuing MCP tool calls. Otherwise the first tool-side merge-write (e.g.
    # persisting a default workspace) can mint an emailless skeleton doc that
    # the web app never backfills. Best-effort; never blocks token issuance.
    profile_status = ensure_user_profile(user_id)

    # And give them somewhere for those tool calls to land. Provisioning used to
    # happen only in the browser, at `/workspace/new`, which an MCP-first user
    # never reaches — so they connected an AI client to an account holding no
    # workspace, and every workspace-scoped tool answered "this account has no
    # workspace yet". Connected and inert, with the only fix behind a web app
    # they had no reason to open.
    #
    # Idempotent, and idempotent in the app rather than here: it calls the same
    # provisioning the browser's `/workspace/new` calls, so whichever gets there
    # first, the account ends up with exactly one workspace.
    workspace_status = ensure_default_workspace(user_id)

    # Create refresh token (opaque), then the access token (JWT) that names it
    # as its grant.
    refresh_token = secrets.token_urlsafe(48)
    access_token = create_access_token(user_id, scope, body.client_id, grant_id(refresh_token))
    # Read before storing, or the grant we are about to write counts itself.
    is_first_client = not has_live_grant(user_id, exclude_client_id=body.client_id)
    store_refresh_token(refresh_token, user_id, body.client_id, scope)

    # `get_client_name` was deleted in #681 along with the tool-call logger
    # that was its only caller; `get_client` carries the same field.
    client_name = (get_client(body.client_id) or {}).get("client_name", "Unknown")

    # `profile_status == "backfilled"` identifies an MCP-first user: one whose
    # account came into existence here rather than in the web app. They used to
    # produce no `sign_up` at all, so the activation funnel started one step
    # short of the population this product was repositioned around — every
    # MCP-first user entered at `ai_client_connected` with nothing above it.
    #
    # Emitted before `ai_client_connected` so the funnel's steps land in order,
    # and gated on the claim so the web half cannot also count this account. The
    # extra Auth read costs one round-trip once per account, ever.
    if profile_status == "backfilled":
        signup_locale = auth_req.get("locale") if auth_req.get("locale") in SUPPORTED_LOCALES else "en"
        # The account's channel is the AI client that created it (#3289).
        acquisition = ai_client_acquisition(client_name, signup_locale)
        acquisition_props = acquisition_person_properties(acquisition)
        claim = claim_signup_event(user_id, acquisition)
        if claim:
            try:
                method, provider_id = auth_method_for(get_firebase_user(user_id))
            except Exception:
                # error-reporting: log-only — an unlabelled method is worth far
                # more than a dropped signup.
                method, provider_id = "unknown", "unknown"
            analytics.capture(
                distinct_id=user_id,
                event=events.SIGN_UP,
                properties={
                    "method": method,
                    "provider_id": provider_id,
                    # No browser session exists for these users, so without this
                    # the two signup origins are indistinguishable downstream.
                    "signup_surface": "mcp",
                    # The AI the account was created from ("Claude", "ChatGPT"),
                    # the same property the web half stamps from the consent
                    # URL, so one query on `sign_up` splits signups by AI (#2728).
                    "ai_client": client_name,
                    # The recorded channel, as on `users/{uid}.acquisition`.
                    **acquisition_props["event"],
                },
                set_properties={
                    # The language `/authorize` read from the user's browser
                    # (`ui_locales`, else Accept-Language), else the default. It
                    # was always "en", so a Spanish MCP-first signup got English
                    # lifecycle email. A later web visit or language switch
                    # overwrites it.
                    "locale": signup_locale,
                    # An MCP-first person record has no email until this fires,
                    # which is what makes such a signup unfindable in PostHog.
                    "email": claim["email"],
                    "name": claim["displayName"],
                    **acquisition_props["set"],
                },
                # No browser session exists, so PostHog has no `$initial_*` for
                # this person. The channel is the AI client itself, which is
                # known, not guessed: `source` from its OAuth registration and
                # `medium=ai_client` (#3289).
                set_once_properties={
                    "signup_surface": "mcp",
                    **acquisition_props["set_once"],
                },
            )
            # The admin "New User Signup" email. The web route sends it only when
            # it claims the signup, and this claim got there first, so every MCP-first account
            # went unannounced. Once per account, behind the same claim. Best-effort:
            # an email must never fail the token exchange the client waits on.
            try:
                nextjs_client.notify_signup(
                    user_id,
                    {
                        "email": claim["email"],
                        "displayName": claim["displayName"],
                        "method": method,
                        "clientName": client_name,
                    },
                )
            except Exception:
                # error-reporting: log-only — an internal heads-up to ourselves;
                # the signup itself is already captured above.
                logger.warning("[oauth] signup notification failed", exc_info=True)

    # Step 2 of activation, and the single event this product most needed.
    # Everything before it (consent screen, OAuth redirect) is measurable from
    # the browser; this is the point where an AI client is actually connected,
    # and nothing observed it.
    # Identity on every connect, not just the MCP-first signup above. A user who
    # signed up in the browser but then only ever uses Antwork through their AI
    # still had a person record with no email, because the browser is what
    # normally sets it and they never load the app. Observed in prd: an account with many
    # `mcp_session_started` and no other event of any kind.
    #
    # `$set` rather than `$set_once` so the value tracks Firebase if the user
    # changes their email, and to match what the browser's `identify` does.
    person_properties: dict[str, Any] = {
        "mcp_connected": True,
        "mcp_client_name": client_name,
    }
    person_properties.update(get_user_identity(user_id))

    analytics.capture(
        distinct_id=user_id,
        event=events.AI_CLIENT_CONNECTED,
        properties={
            "client_id": body.client_id,
            "client_name": client_name,
            # Grok Bot and Cursor's cloud agents register as "Cursor" too; the
            # callback is the only thing that separates them from the desktop app.
            "cursor_cloud": _is_cursor_cloud(client_name, auth_req.get("redirect_uri")),
            "is_first_client": is_first_client,
            "profile_status": profile_status,
            # `created` here is an account that would previously have connected
            # into a dead end. Worth counting: it is the size of the hole.
            "workspace_status": workspace_status,
            "scope": scope,
        },
        set_properties=person_properties,
        set_once_properties={"mcp_first_connected_at": _utcnow_iso()},
    )

    return {
        "access_token": access_token,
        "token_type": "Bearer",
        "expires_in": ACCESS_TOKEN_TTL,
        "refresh_token": refresh_token,
        "scope": scope,
    }


def _is_user_disabled(user_id: str) -> bool:
    """True only when Firebase Auth says the user is disabled or gone.

    Fails open on an Auth outage: refusing every refresh then would log every
    user out of their AI client, which is worse than a disabled user keeping
    access for the few minutes the outage lasts.
    """
    from firebase_admin import auth as firebase_auth

    # A self-hosted connection is "gone" once its document is: disconnected
    # from the consent page, or its key revoked on the instance.
    connection_id = connection_id_of(user_id)
    if connection_id:
        try:
            return not relay_connections.connection_exists(connection_id)
        except Exception as exc:
            # error-reporting: log-only — transient Firestore read; failing open matches the user check.
            logger.warning("[OAuth] Self-hosted connection check failed: %s", type(exc).__name__)
            return False

    try:
        return bool(get_firebase_user(user_id).disabled)
    except firebase_auth.UserNotFoundError:
        # error-reporting: log-only — a deleted user is an answer, not a fault.
        return True
    except Exception as exc:
        # error-reporting: log-only — transient Auth lookup; failing open is deliberate.
        logger.warning("[OAuth] Disabled-user check failed for %s: %s", user_id, exc)
        return False


def _handle_refresh_token(body: TokenRequest) -> dict:
    """Rotate refresh token and issue new access token."""
    if not body.refresh_token:
        raise OAuthTokenError("invalid_request", "refresh_token is required")

    try:
        verification = verify_refresh_token_detailed(body.refresh_token)
    except StorageUnavailable:
        # A transient backend fault, not a bad token. Return 503 so the client
        # retries instead of treating refresh as a hard auth failure and
        # dropping the user back through consent. verify_refresh_token already
        # logged the fault with frames.
        raise HTTPException(503, "Token verification temporarily unavailable")

    if not verification.ok:
        logger.warning("[OAuth] Refresh token rejected (token=%s...)", body.refresh_token[:12] if body.refresh_token else "None")
        # The user is about to be sent back through consent by their client, and
        # this is the only place that knows why. Attributable only when the
        # document still existed — an `unknown_token` has no owner to name, so
        # it is counted against the client instead of inventing a person.
        if verification.user_id:
            analytics.capture(
                distinct_id=verification.user_id,
                event=events.AI_CLIENT_RECONNECT_REQUIRED,
                properties={
                    "reason": verification.reason,
                    "client_id": verification.client_id or body.client_id,
                },
            )
        raise OAuthTokenError("invalid_grant", "Invalid or expired refresh token")

    token_data = verification.data
    assert token_data is not None  # `verification.ok` is exactly this check

    user_id = token_data["user_id"]

    # A disabled Firebase user keeps no AI access. Without this, disabling an
    # account stopped the web app but left every MCP grant refreshing for 30
    # days, and blocking one would take deleting its refresh tokens by hand. The old token is
    # revoked here, so the client is sent back
    # through consent, where a disabled user cannot sign in.
    if _is_user_disabled(user_id):
        logger.warning("[OAuth] Refresh refused: user %s is disabled", user_id)
        revoke_refresh_token(body.refresh_token)
        raise OAuthTokenError("invalid_grant", "Invalid or expired refresh token")
    client_id = token_data["client_id"]
    scope = token_data["scope"]

    # A confidential client's refresh token is useless without its secret, so a
    # leaked token alone cannot mint access. Checked against the client the
    # grant belongs to, not whatever `client_id` the request claims.
    _authenticate_client(client_id, body.client_secret)

    # Issue new tokens, then rotate the old one into the new one. The link is
    # what lets a later reuse of the old token tell "the client never got the
    # new one" from "two parties hold this grant" (storage.verify_refresh_token_detailed).
    new_refresh_token = secrets.token_urlsafe(48)
    access_token = create_access_token(user_id, scope, client_id, grant_id(new_refresh_token))
    store_refresh_token(new_refresh_token, user_id, client_id, scope)
    rotate_refresh_token(
        body.refresh_token,
        new_refresh_token,
        replaces_successor=verification.replaces_successor,
    )

    return {
        "access_token": access_token,
        "token_type": "Bearer",
        "expires_in": ACCESS_TOKEN_TTL,
        "refresh_token": new_refresh_token,
        "scope": scope,
    }


# ---------------------------------------------------------------------------
# Token Revocation: POST /oauth/revoke  (RFC 7009)
# ---------------------------------------------------------------------------

@router.post("/oauth/revoke")
async def oauth_revoke(request: Request):
    """RFC 7009 token revocation endpoint.

    Clients call this on logout / disconnect to invalidate a refresh token.
    Spec requires:
      - Accept `token` (required) and `token_type_hint` (optional).
      - Return HTTP 200 with empty body on success.
      - Return HTTP 200 with empty body even when the token is unknown,
        expired, or already revoked — clients aren't supposed to be able
        to probe token validity through this endpoint.
      - Accept both `refresh_token` and `access_token` hints. An access token
        names its grant, so revoking one revokes the grant (RFC 7009 §2.1
        allows it): its access tokens stop on their next request, not an hour
        later.

    Accepts both form-urlencoded (OAuth standard) and JSON bodies, matching
    the token endpoint's behavior.
    """
    content_type = request.headers.get("content-type", "")

    if "application/x-www-form-urlencoded" in content_type:
        form = await request.form()
        token = form.get("token")
        token_type_hint = form.get("token_type_hint")
    else:
        try:
            data = await request.json()
        except Exception:
            # error-reporting: log-only — a malformed body falls through to the
            # RFC 7009 missing-token response below.
            data = {}
        token = data.get("token")
        token_type_hint = data.get("token_type_hint")

    # Missing-token is the only client error RFC 7009 carves out.
    if not token or not isinstance(token, str):
        raise HTTPException(400, "token is required")

    # An access token (a JWT, whatever the hint says: refresh tokens have no
    # dots) revokes the grant it names. One we cannot verify, or one minted
    # before tokens named a grant, is a 200 no-op per RFC 7009 §2.2.
    if token.count(".") == 2:
        payload = verify_access_token(token)
        grant = revoke_grant(payload["rt"]) if payload and payload.get("rt") else None
    elif token_type_hint == "access_token":
        logger.info("[OAuth] /revoke called with access_token hint for a non-JWT; no-op")
        return JSONResponse(content={}, status_code=200)
    else:
        # A refresh token: soft-revoke it if it exists. revoke_refresh_token is
        # idempotent and returns None for unknown tokens — we deliberately don't
        # surface that (RFC 7009 §2.2). disconnect_client=True clears
        # last_active_user_id so the AI-gate picks up the disconnect on its next
        # 3s poll (rotation calls in _handle_refresh_token deliberately leave
        # that flag false).
        grant = revoke_refresh_token(token, disconnect_client=True)
    if grant and not grant.already_revoked:
        logger.info("[OAuth] Grant revoked via /revoke")
        # The one place that sees a user deliberately removing us. Counted here
        # and not on the already-revoked branch, because Claude.ai sends two
        # /revoke calls per disconnect and a repeat is the same disconnect.
        # No user on the document means no person to attribute it to — the same
        # rule `ai_client_reconnect_required` follows for an unknown token.
        if grant.user_id and connection_id_of(grant.user_id):
            # Revoking a self-hosted connection's grant deletes its stored key.
            relay_connections.delete_connection(connection_id_of(grant.user_id) or "")
            analytics.capture(
                distinct_id=grant.user_id,
                event=events.SELF_HOSTED_RELAY_DISCONNECTED,
                properties={"via": "oauth_revoke", "client_id": grant.client_id},
            )
        elif grant.user_id:
            analytics.capture(
                distinct_id=grant.user_id,
                event=events.AI_CLIENT_DISCONNECTED,
                properties={"client_id": grant.client_id},
            )
    else:
        # Unknown/already-revoked — still return 200 per spec.
        logger.debug("[OAuth] /revoke called for unknown or already-revoked token")
    return JSONResponse(content={}, status_code=200)
