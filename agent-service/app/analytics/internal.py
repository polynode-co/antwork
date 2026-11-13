"""Which accounts are ours rather than a customer's.

Mirrors ``src/lib/internal-accounts.ts``. Keep the two lists in step, along
with the PostHog project-level ``test_account_filters`` — three parts of one
rule, and drift between them is silent.

Why this exists at all: server events bypass the browser's opt-out completely.
``posthog.opt_out_capturing()`` sets a flag inside the visitor's own SDK, and
this service runs a different client that never sees it, so ``mcp_session_started``
and tool-call events from the team's own accounts arrived unmarked. Before the
browser opt-out shipped, internal accounts were counted as customers — this is
that same problem returning on the server.

Keyed on email, not on Firebase UID: the email rule is one domain plus a few
tool-call events attributed to ``tester-1@example.com``, unmarked. Before

addresses and survives accounts coming and going, whereas the equivalent UID
list was already long in prd and grows with every internal account.
"""

import logging
import os

logger = logging.getLogger(__name__)

INTERNAL_EMAIL_DOMAINS = ("@polynode.co",)

# Iker's personal addresses, from the INTERNAL_EMAILS env var (comma-separated),
# set by the infrastructure repo from the same `access_lists` the app gets.
INTERNAL_EMAIL_ADDRESSES = frozenset(
    e.strip().lower() for e in os.environ.get("INTERNAL_EMAILS", "").split(",") if e.strip()
)

# uid -> bool, for this pod's lifetime. One Firestore read per distinct user.
_INTERNAL_BY_UID: dict[str, bool] = {}


def is_internal_email(email: object) -> bool:
    if not isinstance(email, str):
        return False
    normalised = email.strip().lower()
    return (
        any(normalised.endswith(domain) for domain in INTERNAL_EMAIL_DOMAINS)
        or normalised in INTERNAL_EMAIL_ADDRESSES
    )


def is_internal_user(user_id: str) -> bool:
    """Whether this Firebase UID belongs to an internal account. Never raises.

    A lookup failure is NOT cached: a transient Firestore error must not pin a
    user as external for the rest of the pod's life.
    """
    cached = _INTERNAL_BY_UID.get(user_id)
    if cached is not None:
        return cached

    try:
        from app.firestore.client import get_db

        snap = get_db().collection("users").document(user_id).get()
        email = (snap.to_dict() or {}).get("email") if snap.exists else None
        result = is_internal_email(email)
        _INTERNAL_BY_UID[user_id] = result
        return result
    except Exception as e:
        # error-reporting: log-only — failing open means the event is kept and
        # tagged external, which is recoverable at query time.
        logger.warning("[analytics] internal lookup failed for uid=%s: %s", user_id, e)
        return False


def reset_for_tests() -> None:
    _INTERNAL_BY_UID.clear()
