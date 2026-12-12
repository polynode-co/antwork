# antwork

Drive [Antwork](https://antwork.io/?ref=github) from your terminal. Draft, schedule and publish social posts
without opening an AI host.

```bash
npm install -g antwork
antwork login
antwork whoami
```

## Status

Early. `login`, `whoami`, `tools`, the raw `tool` escape hatch, `upload` and `media add` work. The designed verbs
(`post`, `schedule`, `accounts`, `calendar`) are next. Until 1.0 the flag surface may change —
though the exit codes and `--json` shape are already treated as a contract.

## Commands

```
antwork login                     Sign in through your browser
antwork logout                    Forget the stored credentials
antwork whoami                    Your plan, workspaces and quota (from list_workspaces)
antwork tools                     List every available tool
antwork tool <name> [key=value]   Call any tool directly
antwork upload <file> [post_id ...] [--workspace <id>]
                                  Upload a local file and attach it to posts
antwork media add <files...> [--attach <post_id,...>] [--workspace <id|name>]
                                  Upload many local files, 3 at a time
```

Global flags: `--json` for machine-readable output, `--version`, `--help`.

### The escape hatch

The CLI has no shorthand verbs yet, so `antwork tool` calls any tool the server lists
(`antwork tools` shows them):

```bash
antwork tool list_posts status=draft limit=20
antwork tool get_post_context platform=linkedin
antwork tool add_media attach_to_post_ids='["abc123"]' media_urls=@media.json
```

Values are typed by shape: `true`/`false`/`null` and plain integers are coerced, `[...]` and `{...}`
are parsed as JSON, `@file.json` is read and parsed, and anything else stays a string. Prefix with
`\` to force a string — `text=\true`, `handle=\@antwork`.

Numbers only coerce when the round trip is lossless, so an id like `0123` stays a string.

### Media from your machine

`antwork upload ./launch.png abc123 def456` stores the file in your media library and attaches it to
both posts in one step (images, videos and PDFs, up to 1 GB). Leave the post ids off to only add it
to the library.

### Many files at once

```bash
antwork media add clips/*.mp4                          # library only
antwork media add a.mp4 b.mp4 c.mp4 --attach p1,p2,p3  # one clip per post, in order
antwork media add 1.png 2.png 3.png --attach p1        # all three on one post, in this order
antwork media add clips/*.mp4 --json                   # one result per file, for scripts and agents
```

Every file is checked before anything uploads: a missing path, an unsupported type (images: png,
jpg, gif, webp, avif up to 10 MB; video: mp4, mov, webm and PDF up to 1 GB) or a miscounted
`--attach` refuses the whole batch with exit `2` and lists every problem. Files then upload three
at a time, each through its own `add_media` upload address, with a progress line per file on stderr
and a table at the end (file, status, media id, URL or error).

`--attach` takes either one post id per file, matched in order, or a single post id for all of them.
With a single post the files are attached after every upload has finished, in the order you gave
them, and only if all of them uploaded (a carousel missing a slide is a different post).

A file that fails does not stop the others. A refusal every later file would meet too (storage
full, too many failed uploads, an ambiguous workspace, a lost sign-in) stops starting new ones. The
command exits `1` if any file did not upload or attach, and prints the command that finishes the
batch (`retry` in `--json`).

## How auth works

`antwork login` runs the standard native-app OAuth flow: it opens a loopback listener, registers
itself as a public client, sends you to Antwork in a browser, and exchanges the returned code using
PKCE. Nothing is copied and pasted, and no password reaches this tool.

It stores a refresh token — **not** a password — at `~/.antwork/credentials.json`, mode `0600`.
That token grants full access to your Antwork account, including publishing. Treat the file the way
you treat `~/.aws/credentials`. `antwork logout` deletes it, and you can revoke the client from
Antwork's connected-AI settings.

Access tokens last one hour and are refreshed automatically. Refresh tokens last 30 days and rotate
on every use, so a CLI you use weekly never asks you to sign in again; one you leave for a month
will.

### Signing in over SSH or from a dev container

The browser runs on your laptop but the callback goes to loopback on the *remote* machine, so the
plain flow cannot complete. Pin the port and forward it:

```bash
ssh -L 51337:127.0.0.1:51337 your-host
ANTWORK_CALLBACK_PORT=51337 antwork login
```

## Not supported: CI and headless automation

Antwork's authorization server offers only the authorization-code and refresh-token grants — there
is no device-code flow, no client-credentials grant and no API keys. Every first login therefore
needs a human at a browser, which makes this unsuitable for GitHub Actions or cron. Do not try to
bake a refresh token into CI: it rotates on every use, so the first run would invalidate it.

## Environment

| Variable | Purpose |
|---|---|
| `ANTWORK_MCP_URL` | Point at a different server (default `https://api.antwork.io/mcp`) |
| `ANTWORK_CREDENTIALS` | Move the credentials file |
| `ANTWORK_CALLBACK_PORT` | Pin the loopback port, for SSH forwarding |
| `ANTWORK_DEBUG` | Print stack traces on failure |

## Development

Built from the repository root, because the package shares the root TypeScript install:

```bash
npm run cli:build     # tsc -p packages/cli
npm test              # CLI tests run in the root jest suite
```

The CLI has **no runtime dependencies** — argument parsing is `node:util`, crypto is `node:crypto`,
HTTP is the global `fetch`.

## License

MIT
