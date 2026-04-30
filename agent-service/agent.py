"""ADK entrypoint for `adk web` / `adk run` local testing."""

from app.agent.workspace_agent import build_agent

root_agent, _, _ = build_agent(language="en")

