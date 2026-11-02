# Antwork for Make

A Make custom app on top of Antwork's public REST API (`https://antwork.io/api/v1`, spec in
`public/openapi.json`), kept in Make's local-workspace layout (`makecomapp.json` + IML JSON files)
so it lives in Git and deploys with the Make Apps SDK.

## What it does

| Kind | Key | Endpoint | Scope |
|---|---|---|---|
| Connection | `antwork` (API key, Bearer) | `GET /workspaces` to validate | `read` |
| Trigger | `watchPublishedPosts` | `GET /posts?status=published` (cursor pagination, date trigger on `publishedAt`, epoch) | `read` |
| Action | `createDraftPost` | `POST /posts` with `draft: true`; a refused target fails the module | `write` |
| Action | `uploadMediaFromUrl` | `POST /media` with a public URL; returns the media id for Create a Draft Post | `media` |
| Action | `schedulePost` | `POST /posts/{id}/schedule` | `publish` |
| Action | `publishPost` | `POST /posts/{id}/publish` (labelled as going public) | `publish` |
| Action | `getPost` | `GET /posts/{id}` | `read` |
| Search | `searchPosts` | `GET /posts` by status, workspace, account; `limit` + cursor pagination | `read` |
| Universal | `makeAnApiCall` | any path under `https://antwork.io/api/v1` | key's scopes |
| RPCs | `listWorkspaces`, `listAccounts`, `listDraftPosts` | dropdowns | `read` |

Antwork's rules hold in the scenario UX, as in the Zapier app: one account per post, creating is
a draft, only Schedule or Publish sends a post, and TikTok audience choices stay in Antwork.

Make's review checklist (developers.make.com, App review > Prerequisites) is covered: API-key
sanitization in base and connection, error handling in both, a universal module, `limit` on the
trigger, search and RPCs, and pagination where the API has it.

## Deploy

No VS Code needed: `deploy.mjs` pushes this folder through Make's SDK Apps API.

1. In Make (eu1): profile > **API access** > **+ API token**, scopes `sdk-apps:read` and `sdk-apps:write`.
2. From the repo root, with the token on the clipboard:
   ```
   MAKE_API_TOKEN="$(pbpaste)" node integrations/make/deploy.mjs
   ```
   The first run creates the app and connection and writes `.make-origin.json` (commit it).
   Later runs update the same app. `MAKE_ZONE` defaults to `eu1`.
3. In Make > **Custom apps**, open Antwork, build test scenarios that use every module once
   plus one that produces an error, then request the review from the app's **Review** tab with
   the API docs link (https://antwork.io/docs/api).
