# Post what you shipped, from git

A shell script that turns your recent commits into a draft social post. It collects the commit subjects since a date and runs [Claude Code](https://docs.claude.com/en/docs/claude-code) in headless mode with Antwork's MCP server, which reads the target account's recent posts for its voice and saves a draft. You review the draft in Antwork and publish or schedule it there.

Claude Code may only call `list_social_accounts`, `get_post_context` and `create_post` (`--allowedTools`), so the script can draft but never send a post.

## Set up once

1. Have an Antwork account with the network you want connected ([antwork.io](https://antwork.io/?ref=github), free to start).
2. Connect Antwork to Claude Code, then run `/mcp` inside Claude Code and sign in:

   ```bash
   claude mcp add --transport http antwork https://api.antwork.io/mcp
   ```

   On a machine without a browser (CI, a server), use an API key instead (Antwork: Settings → Developer → API keys, with the write scope):

   ```bash
   claude mcp add --transport http antwork https://api.antwork.io/mcp \
     --header "Authorization: Bearer $ANTWORK_API_KEY"
   ```

## Run it

From inside the repository you want to post about:

```bash
/path/to/examples/post-what-shipped/post-what-shipped.sh                         # last 7 days, LinkedIn
/path/to/examples/post-what-shipped/post-what-shipped.sh "2 weeks ago" bluesky   # since a date, another network
DRY_RUN=1 /path/to/examples/post-what-shipped/post-what-shipped.sh               # print the prompt only
```

Claude answers with the draft's text and its `editUrl`.

## With the Antwork CLI instead

If you write the text yourself, or with another tool, the [`antwork` CLI](../../packages/cli) saves it as a draft with no AI client involved:

```bash
npm install -g antwork && antwork login
antwork tool list_social_accounts
antwork tool create_post account_id=<accountId> text="Shipped this week: dark mode for the docs."
```

## Run it on every release

The same script works in CI after a tag, with `ANTWORK_API_KEY` stored as a CI secret and the `claude mcp add … --header` form above. Keep the key out of the repository.
