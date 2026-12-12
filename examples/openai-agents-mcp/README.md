# OpenAI Agents SDK + Antwork over MCP

An agent built with the [OpenAI Agents SDK](https://openai.github.io/openai-agents-python/) that connects to Antwork's hosted MCP server and saves a draft post in the voice of one of your connected accounts.

It authenticates with an Antwork API key sent as a bearer token, so it needs no browser and runs in CI or on a server. A tool filter limits it to three tools: `list_social_accounts`, `get_post_context` and `create_post`. It saves drafts only; you publish them from Antwork.

## Run it

You need Python 3.10 or later, an OpenAI API key, and an Antwork account with at least one connected social account ([antwork.io](https://antwork.io/?ref=github), free to start).

```bash
cd examples/openai-agents-mcp
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

export OPENAI_API_KEY=sk-...    # from platform.openai.com
export ANTWORK_API_KEY=ak_...   # Antwork: Settings → Developer → API keys, with the write scope
python agent.py "Announce that our docs site now has a dark mode"
```

The answer has the draft's text, the account it is for and an `editUrl` that opens it in Antwork.

| Variable | Default | |
|---|---|---|
| `ANTWORK_API_KEY` | (required) | An Antwork API key. `write` is enough for drafts |
| `OPENAI_API_KEY` | (required) | Read by the Agents SDK |
| `ANTWORK_MCP_URL` | `https://api.antwork.io/mcp` | Point it at `http://localhost:8081/mcp` for a self-hosted copy |
| `OPENAI_MODEL` | the SDK's default | Any model the Agents SDK supports |

## Let it send posts

Add `"schedule_post"` or `"publish_post"` to `ALLOWED_TOOLS` in `agent.py`, and give the key the `publish` scope. Before you do, read [what the MCP tools can change](../../README.md#what-the-mcp-tools-can-change). A workspace that needs a person to approve each post can turn on approvals in Antwork, and then no tool can send a post without that approval.

## Never commit keys

The example reads both keys from the environment. Keep them out of the repository and out of shell history you share.
