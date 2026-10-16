"""Pinterest boards for MCP drafting.

A pin cannot exist outside a board. The web composer makes the user pick one;
MCP had no way to, so every Pinterest post drafted by a model relied on the
publisher's first-board fallback — which was broken until #1341 — and a user
with several boards never got to say which one.

The boards themselves come from the Next.js app (`nextjs_client.
list_pinterest_boards`), where the lookup, pagination and token refresh live
next to the publisher that uses the same helper.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from app.mcp import nextjs_client

logger = logging.getLogger(__name__)


async def fetch_boards(workspace_id: str, account_id: str) -> dict[str, Any]:
    """`{"boards": [...]}` on success, else `{"boards": None, "boardsError": ...}`.

    Never raises: a board lookup enriches a drafting response and must not cost
    the draft itself.
    """
    try:
        data = await asyncio.to_thread(
            nextjs_client.list_pinterest_boards, workspace_id, account_id
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — Pinterest refusing the lookup (expired
        # token, outage) is relayed to the model, not a defect of ours.
        payload = refusal.payload
        return {
            "boards": None,
            "boardsError": payload.get("message") or "Pinterest boards could not be loaded.",
            "reconnect": bool(payload.get("reconnect")),
        }
    except Exception:
        # The agent -> Next.js internal boundary is ours; a failure crossing it
        # is worth an $exception.
        logger.exception("[pinterest_boards] internal boards lookup failed")
        return {"boards": None, "boardsError": "Pinterest boards could not be loaded."}

    boards = [
        {"id": b.get("id"), "name": b.get("name", "")}
        for b in (data.get("boards") or [])
        if isinstance(b, dict) and b.get("id")
    ]
    return {"boards": boards}


async def create_board(workspace_id: str, account_id: str, name: str) -> dict[str, Any]:
    """`{"board": {"id", "name"}}` once Pinterest made it, else an error payload.

    The board is made by the Next.js app with the helper the composer's
    "Create board" dialog uses. Pinterest refusing (a duplicate name, an
    expired token) comes back as `pinterest_board_create_failed` with its
    reason, so the model can relay it.
    """
    try:
        data = await asyncio.to_thread(
            nextjs_client.create_pinterest_board, workspace_id, account_id, name
        )
    except nextjs_client.InternalRefusal as refusal:
        # error-reporting: log-only — Pinterest's refusal is the answer.
        payload = refusal.payload
        return {
            "error": "pinterest_board_create_failed",
            "message": payload.get("message") or "Pinterest did not create the board.",
            **({"reconnect": True} if payload.get("reconnect") else {}),
        }
    except Exception:
        # The agent -> Next.js internal boundary is ours.
        logger.exception("[pinterest_boards] internal board create failed")
        return {
            "error": "pinterest_board_create_failed",
            "message": "The Pinterest board could not be created right now.",
        }
    board = data.get("board") if isinstance(data, dict) else None
    if not isinstance(board, dict) or not board.get("id"):
        logger.error("[pinterest_boards] board create returned no board: %r", data)
        return {
            "error": "pinterest_board_create_failed",
            "message": "The Pinterest board could not be created right now.",
        }
    return {"board": {"id": board["id"], "name": board.get("name", "")}}


def board_instruction(boards: list[dict] | None) -> str:
    """What the model should do about the board, given the account's boards."""
    if boards is None:
        return (
            "Pinterest publishes every pin to a board, and the boards could not be "
            "loaded right now. If the user names a board, pass its id as "
            "`pinterest_board_id`; otherwise Antwork uses the account's first board."
        )
    if not boards:
        return (
            "This Pinterest account has NO boards, and Pinterest cannot publish a pin "
            "without one. Tell the user before drafting. A board can be made by "
            "update_post with `platform_options: {\"newBoardName\": \"<name>\"}` "
            "on the draft (the pin is then set to it), in the draft's Pinterest "
            "settings in the Antwork composer (`settingsUrl`), or on pinterest.com. "
            "Scheduling and publishing will refuse until one exists."
        )
    if len(boards) == 1:
        return (
            f"Pins go to the account's only board, \"{boards[0]['name']}\". "
            "No need to ask."
        )
    return (
        "Pinterest publishes every pin to a board and this account has several. "
        "Ask the user which one (or infer it from the topic and say so), then pass "
        "its id as `pinterest_board_id` to create_post / update_post, or on the "
        "variant in create_campaign. Without one, the first board is used."
    )


def chosen_board_id(post: dict) -> str | None:
    """The board stored on a post for its own account, if any."""
    metadata = post.get("platformMetadata") or {}
    own = metadata.get(post.get("accountId") or "") if isinstance(metadata, dict) else None
    board = own.get("boardId") if isinstance(own, dict) else None
    return board.strip() if isinstance(board, str) and board.strip() else None


async def validate_board_choice(
    workspace_id: str, account_id: str, board_id: str
) -> dict[str, Any] | None:
    """None when `board_id` may be stored for this account, else an error payload.

    An unknown id is refused with the real list so the model can retry in one
    hop. When Pinterest cannot be asked, the id is accepted: the publisher will
    report a genuinely wrong one, and blocking the edit on an outage is worse.
    """
    info = await fetch_boards(workspace_id, account_id)
    boards = info.get("boards")
    if boards is None:
        return None
    if any(b["id"] == board_id for b in boards):
        return None
    return {
        "error": "unknown_pinterest_board",
        "message": (
            f"'{board_id}' is not a board on this Pinterest account. Use one of the "
            "ids in `boards`."
        ),
        "boards": boards,
    }


async def draft_board_notice(
    workspace_id: str, account_id: str, chosen: str | None
) -> dict[str, Any] | None:
    """The `pinterestBoard` block for a Pinterest draft with no board chosen.

    None when a board was chosen. Otherwise it carries the boards and what to do,
    so the host asks the user instead of handing over a post that pins to an
    arbitrary board, or cannot publish at all.
    """
    if chosen:
        return None
    info = await fetch_boards(workspace_id, account_id)
    boards = info.get("boards")
    notice: dict[str, Any] = {
        "boardChosen": False,
        "boards": boards,
        "message": board_instruction(boards),
    }
    if boards == []:
        notice["cannotPublish"] = True
    if info.get("reconnect"):
        notice["reconnect"] = True
    return notice
