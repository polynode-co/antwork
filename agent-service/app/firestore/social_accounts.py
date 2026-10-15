"""Social accounts Firestore operations."""

from __future__ import annotations

from typing import Any

from google.cloud.firestore_v1.base_query import FieldFilter

from .client import get_db
from .posts import _timestamp_to_iso


def get_workspace_social_accounts(
    workspace_id: str, *, inline_avatars: bool = True
) -> list[dict[str, Any]]:
    """Retrieve active social accounts for a workspace.

    `inline_avatars` controls the `profileImageDataUrl` field — a base64
    `data:` URL of each avatar, present so MCP-app iframes can show one.
    Sandbox iframes are origin-isolated and cannot load external images, so
    inlining is the only way that panel gets a picture.

    Pass False when nothing will render it. The field is by far the largest
    thing in the payload, and it ships twice — once in the JSON text block,
    once in `structuredContent`. On a host that cannot use it, that is pure
    weight, and on 2026-08-30 it was enough weight to push
    `list_social_accounts` past ChatGPT's tool-result cap: the tool succeeded,
    the model received nothing, and it re-called in a loop.

    `profileImageUrl` is always present either way, so a host that can fetch
    an HTTPS image loses nothing.
    """
    from concurrent.futures import ThreadPoolExecutor

    from app.storage.firebase_storage import ensure_firebase_token, to_inline_data_url

    db = get_db()
    docs = (
        db.collection("social_accounts")
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .where(filter=FieldFilter("isActive", "==", True))
        .stream()
    )

    # Build the base entries first (no network calls), then fan out the
    # avatar inlining in parallel — `to_inline_data_url` does two GCS HTTP
    # round-trips per blob (reload + download); doing them serially for
    # 4-8 connected accounts adds 1.5–3 s to every list_social_accounts
    # call. The helper has its own TTL cache, so subsequent calls hit it
    # without reaching the thread pool at all.
    raw_entries: list[tuple[dict[str, Any], str]] = []
    for doc in docs:
        data = doc.to_dict() or {}
        raw_avatar = data.get("profileImageUrl", "")
        entry: dict[str, Any] = {
            "id": doc.id,
            "platform": data.get("platform", ""),
            "accountName": data.get("accountName", ""),
            "accountHandle": data.get("accountHandle", ""),
            "accountType": data.get("accountType", "personal"),
            "profileImageUrl": ensure_firebase_token(raw_avatar),
            "tokenHealthStatus": data.get("tokenHealthStatus", "healthy"),
            # Lets the connections panel say "expires in 6d" instead of the
            # bare status word. Absent on platforms whose tokens don't expire.
            "expiresAt": _timestamp_to_iso(data.get("expiresAt")),
            "connectedAt": _timestamp_to_iso(data.get("connectedAt")),
        }
        raw_entries.append((entry, raw_avatar))

    if raw_entries and inline_avatars:
        with ThreadPoolExecutor(max_workers=min(8, len(raw_entries))) as pool:
            inline_results = list(pool.map(lambda u: to_inline_data_url(u), [u for _, u in raw_entries]))
        for (entry, _), inline in zip(raw_entries, inline_results):
            if inline:
                entry["profileImageDataUrl"] = inline

    return [entry for entry, _ in raw_entries]


def workspace_has_active_social_account(workspace_id: str) -> bool:
    """Whether the workspace has an active connection, at the cost of ONE read.

    Same filters as `get_workspace_social_accounts` (so no new index), but
    `.limit(1)` and no avatar work: for callers that only need the yes/no.
    """
    docs = (
        get_db()
        .collection("social_accounts")
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .where(filter=FieldFilter("isActive", "==", True))
        .limit(1)
        .stream()
    )
    return any(True for _ in docs)


def get_workspace_pending_payment_accounts(workspace_id: str) -> list[dict[str, Any]]:
    """Accounts in the workspace that were connected but are waiting on payment.

    An account connected past the free allowance is parked as
    `billingState: pending_payment` with `isActive: false` until its Stripe
    checkout completes (`src/lib/socials/account-billing.ts`). The active-only
    query above cannot see it, so without this the MCP surface reported an
    account the user had just connected as simply absent. One read when there
    are none. Equality-only filters, so no composite
    index.
    """
    docs = (
        get_db()
        .collection("social_accounts")
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .where(filter=FieldFilter("billingState", "==", "pending_payment"))
        .stream()
    )
    out: list[dict[str, Any]] = []
    for doc in docs:
        data = doc.to_dict() or {}
        out.append({
            "id": doc.id,
            "platform": data.get("platform", ""),
            "accountName": data.get("accountName", ""),
            "accountHandle": data.get("accountHandle", ""),
        })
    return out


def get_social_accounts_by_ids(account_ids: list[str]) -> dict[str, dict[str, Any]]:
    """Look up social accounts by document IDs. Returns {id: account_data}."""
    if not account_ids:
        return {}

    db = get_db()
    result: dict[str, dict[str, Any]] = {}
    for aid in account_ids:
        doc = db.collection("social_accounts").document(aid).get()
        if doc.exists:
            data = doc.to_dict() or {}
            result[aid] = {
                "platform": data.get("platform", ""),
                "accountName": data.get("accountName", ""),
                "accountHandle": data.get("accountHandle", ""),
            }
    return result


def get_social_account(account_id: str) -> dict[str, Any] | None:
    """Retrieve the full social account document by ID."""
    doc = get_db().collection("social_accounts").document(account_id).get()
    if not doc.exists:
        return None
    data = doc.to_dict() or {}
    data["id"] = doc.id
    return data


def update_social_account(account_id: str, data: dict[str, Any]) -> None:
    """Partial update on a social account document."""
    get_db().collection("social_accounts").document(account_id).update(data)


def safe_update_social_account(account_id: str, data: dict[str, Any]) -> bool:
    """Update social account, returning False (instead of raising) if doc is not found."""
    try:
        update_social_account(account_id, data)
        return True
    except Exception as exc:
        from google.api_core.exceptions import NotFound
        if isinstance(exc, NotFound):
            return False
        raise
