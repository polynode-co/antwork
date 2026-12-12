# REST API: save a draft from a script

A dependency-free TypeScript script that calls Antwork's REST API with an API key from the environment: it lists your connected accounts (`GET /accounts`) and saves one draft (`POST /posts` with `draft: true`). It never publishes.

## Run it

You need Node 22.18 or later (it runs `.ts` files directly) and an Antwork account with a connected social account ([antwork.io](https://antwork.io/?ref=github), free to start).

```bash
cd examples/rest-api
export ANTWORK_API_KEY=ak_...   # Antwork: Settings → Developer → API keys, with the write scope

node draft-post.ts                                    # drafts a test post on your first active account
node draft-post.ts <accountId> "Shipped dark mode today."
```

It prints your accounts, then the draft's `editUrl`, where you review it and schedule or publish it.

| Variable | Default | |
|---|---|---|
| `ANTWORK_API_KEY` | (required) | An Antwork API key. `write` is enough for drafts; publishing needs `publish` |
| `ANTWORK_API_URL` | `https://antwork.io/api/v1` | `http://localhost:3000/api/v1` for a self-hosted copy |

## From here

- **Publish or schedule:** leave out `draft`, and add `scheduledFor` (an ISO 8601 time) to schedule. That needs a key with the `publish` scope.
- **One post on several networks:** send `posts`, one entry per account, each with its own copy.
- The whole API is in [`public/openapi.json`](../../public/openapi.json) and at [antwork.io/docs/api](https://antwork.io/docs/api?ref=github). Every error has a stable `error.code`.

`test/unit/examples.test.ts` runs this script against a local stand-in for the API, so it stays in step with the code.
