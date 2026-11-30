# Antwork

The social media scheduler your AI runs. Connect Claude, ChatGPT or any MCP client, and your AI drafts, schedules and publishes posts across your accounts, in each account's own voice. The web app covers the calendar, media library and analytics.

Hosted at [antwork.io](https://antwork.io), free to start. This repository is the whole product, under the [AGPL-3.0](LICENSE).

## What it does

- **An MCP server for social media.** 23 tools to draft, schedule, publish, measure and reply, plus Autopilot routines your AI runs on a schedule.
- **14 networks:** LinkedIn, X, Facebook, Instagram, Threads, TikTok, YouTube, Pinterest, Bluesky, Mastodon, Telegram, Discord, Slack and Google Business Profile.
- **Per-account voice.** Drafts read each account's recent posts (`get_post_context`); nothing is stored as a voice profile.
- **One post, a version per network.** Each version has its own copy, schedule and result.
- **A REST API and a CLI** that behave like the MCP server (`src/lib/surfaces/capabilities.ts` keeps them in step).

## Architecture

| Path | What it is |
|---|---|
| `src/` | Next.js app (App Router, TypeScript, next-intl en/es): the UI, the API routes, OAuth callbacks and every call to a network |
| `agent-service/` | Python FastAPI service: the MCP server (`app/mcp/server.py`) and the MCP OAuth provider (`app/oauth/`) |
| `packages/cli` | The `antwork` CLI, an MCP client (MIT) |
| `integrations/` | Zapier, Make and Power Platform connectors over the REST API |
| `test/` | Jest unit and integration tests; `test/e2e/` calls real APIs |

Two front doors onto one Firestore database: browsers reach the Next.js app, AI clients reach `agent-service` over MCP. Only the Next.js app holds platform tokens. Scheduled posts are Cloud Tasks that call the app back at publish time.

## Running it yourself

Self-hosting is supported on a best-effort basis: there is no support contract and the hosted version gets features first.

**What works today, as is:** the whole stack on your machine against the Firebase emulators (`npm run dev:emu`, below). No Firebase project and no Google Cloud account are needed for that.

**Your own Firebase project currently needs a code edit.** The Firebase web config is not read from `.env` yet: `src/lib/config.ts` accepts only `NEXT_PUBLIC_ENV=dev` or `prd` and hard-codes Antwork's own two Firebase projects for them. To deploy on your project, replace the `firebase` block and `projectId` of the `prd` branch in `src/lib/config.ts` with your project's web config, and set `GOOGLE_CLOUD_PROJECT` for the agent service. Making this env-driven is planned.

**You bring your own platform apps.** Antwork's hosted version publishes through its own developer app on each network. A self-hosted copy needs its own app on every network you want (X, Meta for Facebook, Instagram and Threads, LinkedIn, TikTok, Google for YouTube and Business Profile, Pinterest, a Telegram bot, and so on), and some networks review apps before they can post for anyone other than you. Put each app's keys in `.env`.

You also need:

- Node 26 (the version in `Dockerfile` and the CI checks) and Python 3.12 with [uv](https://docs.astral.sh/uv/)
- For the Firebase emulators, a Java runtime (11 or later); `dev:emu` fetches a pinned `firebase-tools` through `npx`. Or your own Firebase project (Firestore and Authentication; see above)
- Google Cloud Tasks for scheduled publishing (publishing now works without it)
- [Resend](https://resend.com) for notification emails (sign-in links are sent by Firebase)
- Stripe for plans and billing. Running with billing switched off is not a supported mode yet

```bash
git clone https://github.com/polynode-co/antwork.git && cd antwork
npm install
cp .env.example .env                        # fill in Firebase, Resend and your platform apps
cp agent-service/.env.example agent-service/.env
cd agent-service && uv sync --extra dev && cd ..

npm run dev:emu        # Next.js, the agent service and the Firebase emulators
npm run dev:emu:seed -- --email=you@example.com   # optional demo data, after signing in once
```

**Turn off the marketing site** with `ANTWORK_SELF_HOSTED=true` in `.env`. Antwork's landing page, pricing, blog, comparisons and the other marketing routes then redirect to sign-in, and so does `/`. The app, the docs and the API are unchanged. It is read at request time, so no rebuild is needed.

`dev:emu` also starts an ngrok tunnel (platform OAuth callbacks need a public URL) and the Stripe CLI listener, so install both first. Then point your MCP client at the agent service's `/mcp` endpoint, or use the CLI in `packages/cli`.

## Development

| Need | Command |
|---|---|
| Type-check, lint, unit tests | `npm run type-check`, `npm run lint`, `npm test` |
| Python lint and tests | `cd agent-service && ruff check . && pytest` |
| Unused files and dependencies | `npx knip --include files,dependencies,unlisted,unresolved` |
| Generated docs are current | `node scripts/generate-platform-rules.mjs --check`, `node scripts/generate-openapi.mjs --check` |

`npm run build` does not type-check or lint; run the commands above before a pull request. A pull request runs the same checks on GitHub Actions. See [CONTRIBUTING.md](CONTRIBUTING.md), and [AGENTS.md](AGENTS.md) if you work with an AI coding agent.

## Licence

Antwork is copyright Polynode Technologies, SL, and licensed under the [GNU Affero General Public License v3.0](LICENSE) (see [NOTICE](NOTICE)). If you run a modified version as a network service, you must offer its source to its users. The clients of the public API are MIT: `packages/cli` and the connectors in `integrations/` (Zapier, Make, Power Platform, Raycast). The fonts are under the SIL Open Font License (see [TRADEMARKS.md](TRADEMARKS.md)).

The licence covers the code only. The Antwork name, logo and brand assets are not licensed for reuse: a fork or a hosted copy must use its own name and branding. See [TRADEMARKS.md](TRADEMARKS.md).

Security issues: see [SECURITY.md](SECURITY.md).
