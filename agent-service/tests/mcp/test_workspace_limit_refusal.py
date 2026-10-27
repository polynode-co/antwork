"""create_workspace relays the plan's workspace limit instead of a generic failure."""

from app.mcp import server


def test_workspace_limit_reaches_the_model_with_its_wording():
    payload = {
        "error": "workspace_limit",
        "message": "A plan limit, not an error.",
        "userMessage": "Your Free plan includes 1 workspace. Upgrade here: https://antwork.io/billing?ref=mcp_workspaces.",
        "upgradeUrl": "https://antwork.io/billing?ref=mcp_workspaces",
    }
    assert server._create_workspace_refusal(dict(payload)) == payload
