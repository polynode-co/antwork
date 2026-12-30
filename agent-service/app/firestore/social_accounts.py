"""Social accounts Firestore operations."""

from __future__ import annotations

from typing import Any

from google.cloud.firestore_v1.base_query import FieldFilter

from .client import get_db
from .ids import is_document_id
from .posts import _timestamp_to_iso


def get_workspace_social_accounts(workspace_id: str) -> list[dict[str, Any]]:
    """Retrieve active social accounts for a workspace.

    `profileImageUrl` is the plain avatar URL. There used to be a
    `profileImageDataUrl` beside it, a base64 copy for the MCP-App iframes,
    which could not load external images. It was the largest thing in the
    payload, and enough to push `list_social_accounts` past ChatGPT's
    tool-result cap. Nothing renders an iframe any more, so it is gone.
    """
    from app.storage.firebase_storage import ensure_firebase_token

    db = get_db()
    docs = (
        db.collection("social_accounts")
        .where(filter=FieldFilter("workspaceId", "==", workspace_id))
        .where(filter=FieldFilter("isActive", "==", True))
        .stream()
    )

    accounts: list[dict[str, Any]] = []
    for doc in docs:
        data = doc.to_dict() or {}
        accounts.append({
            "id": doc.id,
            "platform": data.get("platform", ""),
            "accountName": data.get("accountName", ""),
            "accountHandle": data.get("accountHandle", ""),
            "accountType": data.get("accountType", "personal"),
            "profileImageUrl": ensure_firebase_token(data.get("profileImageUrl", "")),
            "tokenHealthStatus": data.get("tokenHealthStatus", "healthy"),
            # Lets a client say "expires in 6d" instead of the
            # bare status word. Absent on platforms whose tokens don't expire.
            "expiresAt": _timestamp_to_iso(data.get("expiresAt")),
            "connectedAt": _timestamp_to_iso(data.get("connectedAt")),
        })

    return accounts


def workspace_has_active_social_account(workspace_id: str) -> bool:
    """Whether the workspace has an active connection, at the cost of ONE read.

    Same filters as `get_workspace_social_accounts` (so no new index), but
    `.limit(1)`: for callers that only need the yes/no.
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
    if not is_document_id(account_id):
        return None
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
