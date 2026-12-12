"""An OpenAI Agents SDK agent that drafts a social post through Antwork's MCP server.

    pip install -r requirements.txt
    export OPENAI_API_KEY=sk-...        # your OpenAI key
    export ANTWORK_API_KEY=ak_...       # Antwork: Settings -> Developer -> API keys
    python agent.py "Announce that our docs site now has a dark mode"

The agent may only call the tools in ALLOWED_TOOLS: it can read your accounts
and their recent posts and save drafts, never publish or schedule. You review
the draft in Antwork (the answer includes its link) and send it from there.
"""

from __future__ import annotations

import asyncio
import os
import sys

from agents import Agent, Runner
from agents.mcp import MCPServerStreamableHttp, create_static_tool_filter

MCP_URL = os.environ.get("ANTWORK_MCP_URL", "https://api.antwork.io/mcp")

# Read and draft only. Add "schedule_post" or "publish_post" here only once
# you want the agent to send posts without you.
ALLOWED_TOOLS = ["list_social_accounts", "get_post_context", "create_post"]

INSTRUCTIONS = """You write social media posts with Antwork's tools.
1. list_social_accounts to see the connected accounts. Pick the account the user names;
   if they name none, pick the first active LinkedIn account, else the first active one.
2. get_post_context for that account, and write in the voice of its recentPosts.
3. create_post with that account_id and your text. It saves a draft; nothing is published.
Answer with the draft's text, the account it is for, and its editUrl."""


async def main(topic: str) -> None:
    api_key = os.environ.get("ANTWORK_API_KEY")
    if not api_key:
        sys.exit("Set ANTWORK_API_KEY (Antwork: Settings -> Developer -> API keys).")

    async with MCPServerStreamableHttp(
        name="antwork",
        params={
            "url": MCP_URL,
            "headers": {"Authorization": f"Bearer {api_key}"},
            "timeout": 30,
        },
        cache_tools_list=True,
        client_session_timeout_seconds=60,
        tool_filter=create_static_tool_filter(allowed_tool_names=ALLOWED_TOOLS),
    ) as antwork:
        agent = Agent(
            name="Social drafter",
            instructions=INSTRUCTIONS,
            mcp_servers=[antwork],
            # Leave OPENAI_MODEL unset to use the SDK's default model.
            **({"model": os.environ["OPENAI_MODEL"]} if os.environ.get("OPENAI_MODEL") else {}),
        )
        result = await Runner.run(agent, f"Draft a post about: {topic}")
        print(result.final_output)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit('Usage: python agent.py "what the post is about"')
    asyncio.run(main(" ".join(sys.argv[1:])))
