<p align="center"><a href="https://antwork.io/?ref=github"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme-banner-dark.png"><img src="docs/readme-banner.png" alt="Antwork, the social media scheduler your AI runs: a bridge from AI clients (Claude, ChatGPT, Cursor, Gemini, Perplexity) to the social networks (LinkedIn, X, Instagram, Facebook, TikTok, YouTube, Threads, Pinterest, Bluesky)."></picture></a></p>

# Antwork

**The open-source social publishing layer for AI agents.** One MCP server, a REST API and a CLI that let Claude, ChatGPT, Cursor or your own agent draft, schedule and publish posts on 14 social networks. Self-host it under the AGPL-3.0, or use the hosted version at [antwork.io](https://antwork.io/?ref=github).

<p>
  <a href="LICENSE"><img alt="Licence: AGPL-3.0" src="https://img.shields.io/github/license/polynode-co/antwork"></a>
  <a href="server.json"><img alt="MCP server: io.antwork/social" src="https://img.shields.io/badge/MCP-io.antwork%2Fsocial-ff6d1f"></a>
  <a href="https://github.com/polynode-co/antwork/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/polynode-co/antwork?style=flat"></a>
  <a href="https://github.com/polynode-co/antwork/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/polynode-co/antwork?sort=date"></a>
</p>

<p align="center"><img src="public/changelog/2026-11/versions.gif" width="768" alt="Claude, with Antwork connected, is asked to announce a spring menu on LinkedIn, X and Instagram for Thursday. It calls create_post and answers with one post in three versions, each written for its network and scheduled for Thursday at 09:00."></p>

## What it does

- **An MCP server for social media.** 24 tools to draft, schedule, publish, measure and reply, plus Autopilot routines your AI runs on a schedule.
- **14 networks:** LinkedIn, X, Facebook, Instagram, Threads, TikTok, YouTube, Pinterest, Bluesky, Mastodon, Telegram, Discord, Slack and Google Business Profile.
- **Per-account voice.** Drafts read each account's recent posts (`get_post_context`); nothing is stored as a voice profile.
- **One post, a version per network.** Each version has its own copy, schedule and result.
- **A REST API and a CLI** that behave like the MCP server (`src/lib/surfaces/capabilities.ts` keeps them in step).

## Quickstart in 60 seconds

The hosted MCP server is `https://api.antwork.io/mcp`. You sign in to Antwork and connect your social accounts in the browser the first time; there is no key to copy for the clients below.

**Claude** (claude.ai and the desktop app): Customize → Connectors → Add → Add custom connector, with `https://api.antwork.io/mcp` as the URL. The free Claude plan allows one custom connector.

**ChatGPT:** Antwork is in ChatGPT's app directory. Search for Antwork there and click Connect; no URL is needed.

**Claude Code:**

```bash
claude mcp add --transport http antwork https://api.antwork.io/mcp
```

Then run `/mcp` in Claude Code to sign in.

**Cursor:** add this to `~/.cursor/mcp.json` (or `.cursor/mcp.json` in a project) and sign in when Cursor asks:

```json
{
  "mcpServers": {
    "antwork": { "url": "https://api.antwork.io/mcp" }
  }
}
```

Then ask, for example: *"Draft a LinkedIn post about what we shipped this week, in my usual voice."* Drafts stay drafts until you ask to publish or schedule them.

**The CLI** ([`packages/cli`](packages/cli)) talks to the same server from your terminal:

```bash
npm install -g antwork
antwork login
antwork tool list_posts status=draft limit=5
```

**Headless agents and CI:** create an API key in Antwork (Settings → Developer) and send it as `Authorization: Bearer $ANTWORK_API_KEY`, to the MCP server or to the REST API at `https://antwork.io/api/v1` ([OpenAPI spec](public/openapi.json), [API docs](https://antwork.io/docs/api?ref=github)). The MCP docs are at [antwork.io/docs/mcp](https://antwork.io/docs/mcp?ref=github).

## Examples

[`examples/`](examples) has three small, runnable examples. They use test values only and read keys from the environment:

| Example | What it does |
|---|---|
| [`post-what-shipped`](examples/post-what-shipped) | Claude Code reads your recent commits and saves a draft post about them through the Antwork MCP server |
| [`openai-agents-mcp`](examples/openai-agents-mcp) | An OpenAI Agents SDK agent that uses Antwork's MCP tools with an API key |
| [`rest-api`](examples/rest-api) | A dependency-free script that lists your accounts and saves a draft through the REST API |

## Supported platforms

| Network | How an account connects | What a self-hosted copy needs |
|---|---|---|
| LinkedIn | OAuth | A LinkedIn developer app. Posting to company pages needs LinkedIn to approve the app for its Community Management API |
| X | OAuth | An X developer app. Posting through the X API is billed by X; check its current plans |
| Facebook | OAuth (Pages) | A Meta app, with App Review for the publishing permissions and business verification before people other than you can use it |
| Instagram | OAuth (professional accounts) | The same Meta app review, for the Instagram publishing permissions |
| Threads | OAuth | The same Meta app review, for the Threads publishing permissions |
| TikTok | OAuth | A TikTok developer app with the Content Posting API. Until TikTok audits the app, its posts can only be private |
| YouTube | OAuth | A Google Cloud project with the YouTube Data API. The default daily quota allows only a few uploads a day; more needs Google's quota review, and the OAuth consent screen needs Google's verification for other users |
| Google Business Profile | OAuth | A Google Cloud project with access to the Business Profile APIs, which Google grants on application |
| Pinterest | OAuth | A Pinterest developer app. A new app starts on limited trial access; standard access is granted on application |
| Bluesky | Handle and app password | Nothing |
| Mastodon | OAuth on the user's server | Nothing: the app registers itself on each server |
| Telegram | A bot added to the channel | A bot from @BotFather |
| Discord | A channel webhook | Nothing |
| Slack | OAuth | A Slack app |

Networks change these rules; the network's own developer docs are the reference.

## Architecture

```mermaid
flowchart LR
  AI["Claude · ChatGPT · Cursor<br/>your agent · antwork CLI"] -- MCP --> Agent["agent-service<br/>(FastAPI, MCP server)"]
  Scripts["Scripts · Zapier · Make<br/>Power Platform · Raycast"] -- "REST /api/v1" --> App
  Browser["Web app"] --> App["Next.js app<br/>(UI, API, OAuth callbacks)"]
  Agent -- internal routes --> App
  App --> DB[("Firestore")]
  Agent --> DB
  App -- "publish at time" --> Networks["14 social networks"]
  Queue["Cloud Tasks or a cron"] -- "due posts" --> App
```

| Path | What it is |
|---|---|
| `src/` | Next.js app (App Router, TypeScript, next-intl en/es): the UI, the API routes, OAuth callbacks and every call to a network |
| `agent-service/` | Python FastAPI service: the MCP server (`app/mcp/server.py`) and the MCP OAuth provider (`app/oauth/`) |
| `packages/cli` | The `antwork` CLI, an MCP client (MIT) |
| `integrations/` | Zapier, Make, Power Platform and Raycast connectors over the REST API |
| `examples/` | Small runnable examples for agent builders |
| `test/` | Jest unit and integration tests; `test/e2e/` calls real APIs |

Two front doors onto one Firestore database: browsers reach the Next.js app, AI clients reach `agent-service` over MCP. Only the Next.js app holds platform tokens. Scheduled posts are Cloud Tasks that call the app back at publish time, or, without a queue, a cron that calls `/api/cron/publish-due`.

## What the MCP tools can change

Nine of the 24 tools only read. The other fifteen write, and these are the ones that act outside a draft:

| What happens | Tools |
|---|---|
| A post goes live in public on a social network | `publish_post` (at once), `schedule_post` (at the time set, with no further prompt), `update_post` with `status: "scheduled"`, `repeat` or `evergreen` (a post re-sent on its own) |
| A live post changes | `update_post` (the text of a published post, on the networks that allow edits) |
| A post is deleted | `delete_post`: from Antwork, and from the networks too with `delete_from_platforms` |
| A public comment reply is posted, or a comment hidden | `reply_to_comment` |
| An account's public profile changes | `update_profile` (a YouTube channel's description and banner; without a new value it only reads the profile) |
| Media is stored, attached, detached or deleted | `add_media` (stores a file, from a link Antwork downloads or an upload), `attach_media` (sets a post's media, which can remove files from it), `delete_media` (removes the library entry; the stored file is not erased) |
| A workspace is created or changed | `create_workspace`, `update_workspace` (name, website, logo, time zone, posting rules), `set_default_workspace` |
| Posts are made on a schedule | `manage_routine` creates, changes, pauses, deletes and starts Autopilot routines. A routine in `draft` mode only drafts; in `schedule` or `publish` mode its runs send posts without a person approving each one |
| A message reaches the Antwork team | `report_issue` (with the session's earlier Antwork tool calls attached) |

`create_post` only saves drafts in Antwork. Connecting a social account is the user's own step: `get_connection_urls` returns the links, and the account is connected when the user opens one and signs in to that network. No tool disconnects an account, invites or removes a member, changes a role, takes a payment or changes the plan; those happen in the web app.

The assistant is told to send a post only after the user approved it, and the sending tools are marked so a client can ask first, but the server cannot see that approval: a workspace that needs a guarantee turns on **approvals** (the Agency plan), where every send waits for a person's yes in Antwork and no tool can give it. A Claude routine's trigger token is pasted by the user in the web app and never passes through a tool.

## Self-host

Self-hosting is supported on a best-effort basis: there is no support contract and the hosted version gets features first.

**The code runs anywhere; the platform access is the work.** Antwork itself is a Next.js app, a Python service and Firestore, and it runs on your machine in a few commands (below). Publishing for real needs your own developer app on every network you want, and several networks review those apps, cap them with quotas or charge for API access before they post for anyone but you: see the last column of [Supported platforms](#supported-platforms). Or use the [hosted version](https://antwork.io/?ref=github), which already has them.

**What works today, as is:** the whole stack on your machine against the Firebase emulators (`npm run dev:emu`, below). No Firebase project and no Google Cloud account are needed for that.

**Your own Firebase project is configured in `.env`.** Set `NEXT_PUBLIC_ENV=prd`, `NEXT_PUBLIC_PROJECT_ID` to your project id and the `NEXT_PUBLIC_FIREBASE_*` values to your web app's config (Firebase console, Project settings, Your apps), then `GOOGLE_CLOUD_PROJECT` and `FIREBASE_STORAGE_BUCKET` in `agent-service/.env`. `NEXT_PUBLIC_*` values are built into the browser bundle, so a Docker build takes them as build args. On the emulators none of this is read: they run as the `demo-antwork` project, which Firebase never resolves to a real one.

**You bring your own platform apps.** Antwork's hosted version publishes through its own developer app on each network. A self-hosted copy needs its own app on every network you want (X, Meta for Facebook, Instagram and Threads, LinkedIn, TikTok, Google for YouTube and Business Profile, Pinterest, a Telegram bot, and so on), and some networks review apps before they can post for anyone other than you. Put each app's keys in `.env`.

You need:

- Node 26 (the version in `Dockerfile` and the CI checks) and Python 3.12 or later with [uv](https://docs.astral.sh/uv/)
- For the Firebase emulators (Firestore, Auth and Storage, so media stays on your machine too; uploads there go through the app, up to 32 MB a file), a Java runtime (11 or later); `dev:emu` fetches a pinned `firebase-tools` through `npx`. Or your own Firebase project (Firestore and Authentication; see above)

Optional on the emulators, needed for a real deployment:

- [ngrok](https://ngrok.com), for a public URL: platform OAuth callbacks and MCP clients that are not on your machine (claude.ai, ChatGPT) need one. Without it `dev:emu` runs on localhost only
- A scheduler that calls the app once a minute, for scheduled posts (see **Publishing scheduled posts** below). Google Cloud Tasks is not needed
- [Resend](https://resend.com) for notification emails (sign-in links are sent by Firebase, and the Auth emulator prints them)
- Stripe and the Stripe CLI for plans and billing, unless you switch billing off (below). Without `STRIPE_SECRET_KEY` the app runs and the webhook listener stays off

```bash
git clone https://github.com/polynode-co/antwork.git && cd antwork
npm install
cp .env.example .env
cp agent-service/.env.example agent-service/.env
openssl rand -base64 48   # paste into MCP_CONNECT_SECRET in .env (dev:emu hands it to the agent too)
openssl rand -base64 48   # paste into OAUTH_JWT_SECRET in agent-service/.env
cd agent-service && uv sync --extra dev && cd ..

npm run dev:emu        # Next.js, the agent service and the Firebase emulators
```

That is enough for the emulators. For a real deployment, also fill in `.env` with your Firebase project, Resend, Stripe (or switch billing off, below) and your platform apps.

### Docker Compose

`compose.yaml` runs the same stack in containers, with nothing installed but Docker: the app, the agent service with the MCP server, and a scheduler container that calls `/api/cron/publish-due` every minute (see **Publishing scheduled posts** below). It reads the same `.env` and `agent-service/.env`, so copy them from the examples and fill in the two secrets first, as above. Pick one of two profiles:

```bash
# Try it out on the Firebase emulators, no cloud account
docker compose --profile emulators up --build

# Your own Firebase project
docker compose --profile firebase-project up --build -d
```

- **`emulators`** adds a container with the Firestore, Auth and Storage emulators as `demo-antwork`, and runs the app as a development server, because the app only talks to the emulators outside a production build. The first page takes a while to compile. Data is kept in the `emulator-data` volume (`docker compose --profile emulators down -v` starts over). Sign in as below: the sign-in link is the "To sign in as …" line in `docker compose logs emulators`. Seed demo data with `docker compose exec app-emulators npm run dev:emu:seed -- --email=you@example.com`. The app and agent share the emulator container's network, so after changing `compose.yaml` restart the whole profile, not one service.
- **`firebase-project`** builds the production image of the app. Fill in your project in `.env` and `agent-service/.env` (see **Your own Firebase project** above), set `CRON_SECRET`, and save a service account key for the project (Firestore, Authentication and Storage admin) as `.secrets/google-credentials.json`, or point `GOOGLE_CREDENTIALS_FILE` in `.env` at it. `NEXT_PUBLIC_*` values are build args, so rebuild after changing one.

Both publish the app on http://localhost:3000 and the agent on http://localhost:8081, bound to localhost; put a reverse proxy with TLS in front for anything public, and set `APP_URL` and `AGENT_URL` to its origins.

**Sign in** at http://localhost:3000/login with any email. No email is sent: the Auth emulator prints the sign-in link in the `dev:emu` output (the `[EMU]` lines). Open it in the same browser. "Continue with Google" opens the emulator's own account picker instead. If `/login` stays on "Redirecting…" after you started the emulators over, the browser still holds a sign-in from the old data: clear the site data for localhost:3000.

**Demo data**, after signing in once: `npm run dev:emu:seed -- --email=you@example.com` (under Compose, the `docker compose exec` form above) adds a workspace with connected accounts, posts and metrics. The seeded accounts hold no platform tokens, so a publish is refused with a reconnect prompt before it reaches the network, and the LinkedIn one is marked as needing a reconnect on purpose.

**Connect an MCP client** to http://localhost:8081/mcp. Without `AGENT_URL` the agent advertises its localhost origin, which a client on the same machine can sign in through; a remote client needs `AGENT_URL` set to a public origin (an ngrok domain). The CLI in `packages/cli` runs on your machine (Node, after `npm install`) and keeps its sign-in in `~/.antwork/credentials.json` (set `ANTWORK_CREDENTIALS` to another path to keep a local sign-in apart from a hosted one):

```bash
npm run cli:build
ANTWORK_MCP_URL=http://localhost:8081/mcp node packages/cli/dist/index.js login
ANTWORK_MCP_URL=http://localhost:8081/mcp node packages/cli/dist/index.js tools
```

**Connect your instance to Claude/ChatGPT** as a custom connector: add your agent service's own URL (`https://your-agent.example/mcp`) in Claude, ChatGPT, Perplexity or another MCP app, with `AGENT_URL` set to that public https origin, and sign in on your own instance. A client that cannot open a sign-in page sends an API key from your instance (Settings → Developer) as the bearer token, on MCP server version 1.0.4 or newer (`version` in `server.json`). The connector listed in those apps connects to Antwork's hosted version only. The code that let the hosted service forward a connection to a self-hosted instance (`agent-service/app/relay/`, "Use my self-hosted Antwork" on the sign-in page) is still in the repository and is off unless `SELF_HOSTED_RELAY_ENABLED=true` is set on the agent service: while it is off, the sign-in page does not offer it, a new connection is refused, and a connection made earlier is answered with what to do instead and its stored key is deleted. More in the docs at `/docs/self-hosting#connect-your-instance`.

**Publishing scheduled posts.** Antwork's hosted version publishes through Google Cloud Tasks. Without a queue (`CLOUD_TASKS_POSTS_SCHEDULER_QUEUE` empty), "publish now" goes out at once, and a scheduled post goes out when something calls `/api/cron/publish-due` after its time. Call it every minute from any scheduler (system cron, a CI schedule, a hosted cron service), with a random `CRON_SECRET` of at least 32 characters set in `.env` (`openssl rand -base64 48`):

```bash
* * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://your-antwork.example/api/cron/publish-due
```

Each call publishes the posts that are due and tries again, a few minutes apart, a post that failed for a reason that may pass (the network was down, for example); after five attempts the post is marked failed. Between calls nothing publishes, so a post goes out up to a minute late. On the emulators `CRON_SECRET` can stay empty and any bearer token works: `curl -H "Authorization: Bearer local-dev" http://localhost:3000/api/cron/publish-due`.

**Turn off the marketing site** with `ANTWORK_SELF_HOSTED=true` in `.env`. Antwork's landing page, pricing, blog, comparisons and the other marketing routes then redirect to sign-in, and so does `/`. The app, the docs and the API are unchanged. It is read at request time, so no rebuild is needed.

**Switch billing off** with `ANTWORK_BILLING_OFF=true` in `.env`, for a deployment without a Stripe account. Read at request time too. With it on:

- every user gets an unlimited plan: no limit on accounts, posts, workspaces, teammates or media storage, and every feature (analytics, comments, webhooks, Autopilot, approvals, client links)
- there is no trial: none is started, and no trial or offer email or banner goes out
- Plan & billing, Invoices and every upgrade or checkout prompt are gone from the app, and `/billing` goes to Connections
- MCP `list_workspaces` and REST `GET /v1/usage` describe the account as given for free (`comped`), with no billing link or offer
- no Stripe client is ever created, even with `STRIPE_SECRET_KEY` set; `/api/stripe/*` and the checkout, plan-change, invoice, trial and X-credit routes under `/api/billing/*` answer 404; the billing jobs (`/api/cron/billing-reconcile`, `/api/cron/pro-trial-sweep`) do nothing

More in the self-hosting docs at [antwork.io/docs/self-hosting](https://antwork.io/docs/self-hosting?ref=github).

**Or use the hosted version, which already has them:** the approved platform apps, the quotas and the publishing queue, at [antwork.io](https://antwork.io/?ref=github), free to start.

## Development

| Need | Command |
|---|---|
| Type-check, lint, unit tests | `npm run type-check`, `npm run lint`, `npm test` |
| Python lint and tests | `cd agent-service && ruff check . && pytest` |
| Unused files and dependencies | `npx knip --include files,dependencies,unlisted,unresolved` |
| Generated docs are current | `node scripts/generate-platform-rules.mjs --check`, `node scripts/generate-openapi.mjs --check` |

`npm run build` does not type-check or lint; run the commands above before a pull request. A pull request runs the same checks on GitHub Actions. See [AGENTS.md](AGENTS.md) if you work with an AI coding agent.

## Contributing

Bug fixes, network quirks, docs and examples are the most useful contributions. [CONTRIBUTING.md](CONTRIBUTING.md) has the steps: branch from `dev`, run the checks above, and sign off your commits (DCO). Issues labelled [good first issue](https://github.com/polynode-co/antwork/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) are small and self-contained, most of them in the CLI and the connectors. For a new feature, open an issue first so the shape is agreed before you build it.

Outside contributions are welcome, most of all in `integrations/`, `packages/cli`, docs, translations and per-network bug fixes; issues labelled `good first issue` are a place to start. Each contributor signs the [contributor licence agreement](CONTRIBUTING.md#contributor-licence-agreement) once (FSFE's Fiduciary License Agreement, which keeps Antwork free and open source) and signs off every commit.

## Licence

Antwork is copyright Polynode Technologies, SL, and licensed under the [GNU Affero General Public License v3.0](LICENSE) (see [NOTICE](NOTICE)). If you run a modified version as a network service, you must offer its source to its users. The clients of the public API are MIT: `packages/cli` and the connectors in `integrations/` (Zapier, Make, Power Platform, Raycast). The fonts are under the SIL Open Font License (see [TRADEMARKS.md](TRADEMARKS.md)).

The licence covers the code only. The Antwork name, logo and brand assets are not licensed for reuse: a fork or a hosted copy must use its own name and branding. See [TRADEMARKS.md](TRADEMARKS.md).

Security issues: see [SECURITY.md](SECURITY.md). Taking part in the project: see the [Code of Conduct](CODE_OF_CONDUCT.md).
