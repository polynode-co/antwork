# Examples

Small, runnable examples of building on Antwork. Each has its own README. They use test values only and read keys from the environment; none of them publishes a post, they save drafts you review in Antwork.

| Example | Surface | What it does |
|---|---|---|
| [`post-what-shipped`](post-what-shipped) | Claude Code + MCP (or the CLI) | Turns your recent git commits into a draft post in your account's voice |
| [`openai-agents-mcp`](openai-agents-mcp) | MCP, Python | An OpenAI Agents SDK agent that drafts a post with Antwork's MCP tools and an API key |
| [`rest-api`](rest-api) | REST API, TypeScript | Lists your accounts and saves a draft, with no dependencies |

They run against the hosted version at [antwork.io](https://antwork.io/?ref=github) by default; each takes a URL variable to point it at a self-hosted copy instead.

`test/unit/examples.test.ts` checks them on every pull request: it runs the REST script against a local stand-in for the API, runs the shell script in dry-run mode, parses the Python, and fails on anything that looks like a real key.
