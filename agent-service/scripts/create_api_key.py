"""Create an MCP API key for a workspace. Run from agent-service root:

    uv run python -m scripts.create_api_key <workspace_id> <user_id> [label]

Prints the plaintext key (shown once, not recoverable).
"""

import sys

# Initialize Firebase before importing auth module
from app.firestore.client import get_db  # noqa: F401
from app.mcp.auth import create_api_key


def main() -> None:
    if len(sys.argv) < 3:
        print(f"Usage: {sys.argv[0]} <workspace_id> <user_id> [label]")
        sys.exit(1)

    workspace_id = sys.argv[1]
    user_id = sys.argv[2]
    label = sys.argv[3] if len(sys.argv) > 3 else "dev-test"

    key = create_api_key(workspace_id, user_id, label=label)
    print(f"\nAPI key created (save this — it cannot be retrieved later):\n\n  {key}\n")


if __name__ == "__main__":
    main()
