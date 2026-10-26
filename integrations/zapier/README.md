# Antwork for Zapier (private)

A Zapier Platform CLI app on top of Antwork's public REST API
(`https://antwork.io/api/v1`, spec in `public/openapi.json`). It is its own npm
package: the root app's tsconfig, jest and lint do not look at it.

## What it does

| Kind | Key | Endpoint | Scope |
|---|---|---|---|
| Auth test | `authentication.test` | `GET /workspaces` | `read` |
| Hidden dropdown | `workspaces` | `GET /workspaces` | `read` |
| Hidden dropdown | `accounts` | `GET /accounts?workspaceId=` (label `Platform · name`) | `read` |
| Polling trigger | `new_published_post` | `GET /posts?status=published&limit=100` | `read` |
| Action | `create_draft_post` | `POST /media` per media URL, then `POST /posts` with `draft: true` | `write` (+ `media`) |
| Action | `schedule_post` | `POST /posts/{id}/schedule` | `publish` |
| Action | `publish_post` | `POST /posts/{id}/publish` (labelled as going public) | `publish` |
| Search | `find_post` | `GET /posts/{id}` (404 = not found) | `read` |

Antwork's rules hold in the Zap UX:

- **One account, one platform per post.** Create Draft Post takes a single account. For several
  accounts, add one step per account, each with its own copy (never one body across accounts).
- **Creating is a draft.** `draft: true` is always sent; without it `POST /posts` publishes.
  "Proposed Time" only stores a time on the draft.
- **Sending is explicit.** Only Schedule Post or Publish Post sends a post.
- TikTok audience/disclosure choices are the owner's, per post, so a TikTok post scheduled or
  published from Zapier fails with `tiktok_choices_needed` and a link to set them in Antwork.

Errors: the API's `{ error: { code, message, param } }` becomes a readable step error with a hint
for the common codes. 401 is `ExpiredAuthError` (reconnect), 429 is `ThrottledError` using
`Retry-After`, and `idempotency_in_flight` is a short `ThrottledError`.

Idempotency: every mutating call sends `Idempotency-Key = hash(zap id, action, body)`. A replayed
Zap step gets the first answer back instead of a second draft or a second publish. Consequence:
the same Zap sending byte-identical input twice within 24h (the API's key TTL) makes one post,
and re-running Publish Post on the same post within 24h replays the first answer rather than
retrying it (retry from Antwork instead).

## Local development

```bash
cd integrations/zapier
npm install
npm test             # jest + nock, no network; also validates the app against Zapier's schema
```

`ANTWORK_API_BASE` overrides the base URL (for example the dev stack); production never sets it.

## Push it privately (Iker)

Install the CLI once: `npm install -g zapier-platform-cli`.

```bash
cd integrations/zapier
npm install
zapier login                 # opens the browser; use the Zapier account that should own the app
zapier register "Antwork"    # once; writes .zapierapprc (app id). Commit it.
zapier validate              # schema + style checks
zapier push                  # uploads version 1.0.0, private to your account
```

Test one Zap:

1. In Antwork, open a workspace, then **Settings > Developer > Manage API keys**, create a key with `read`, `write`,
   `publish` and `media` (test workspace first).
2. In Zapier, **Create Zap**: trigger *Schedule by Zapier* (or any app), action
   **Antwork > Create Draft Post**, connect with the key, pick workspace and account, type text,
   **Test step**. The draft appears in Antwork's composer (`editUrl` in the output).
3. Add **Antwork > Schedule Post** with *Post ID* from step 2 and a time an hour out. Test it,
   then check the calendar in Antwork (unschedule it there if it was only a test).
4. For the trigger: a Zap with **Antwork > New Published Post** loads the newest published
   posts as samples.

Invite testers: `zapier users:add someone@example.com 1.0.0` (they get an email invite), or
`zapier users:links` for a share link. `zapier versions` lists pushes; bump `version` in
`package.json` before each new `zapier push`, then `zapier promote <version>` / `zapier migrate`
when users should move.

## Before a public listing (later)

Zapier's publishing review asks for, roughly:

- **Branding**: a 256x256 PNG logo, app description, category, homepage, and a contact/support
  email (use iker.gonzalez@antwork.io).
- **Help docs**: a public page on antwork.io on how to get an API key and use the Zapier app
  (the `helpText` on the key field should link to it), plus a terms/privacy URL.
- **3+ live Zaps**: at least three real, active Zaps by users other than the integration owner
  using the app before Zapier will review it for the public directory.
- A passing `zapier validate` with no publishing warnings (`zapier validate --include-style`),
  sample data and output field labels on every trigger/action (already present), and a test
  account Zapier's reviewers can use.

## Known API gaps (follow-ups, not changed here)

- **No webhooks**: New Published Post polls (Zapier's default every 1-15 min).
- **No publishedAt order or `publishedAfter` filter** on `GET /posts`: `status=published` without
  a workspace is ordered by `createdAt`, so a post created long ago and published now can fall
  outside the newest 100 and be missed. The trigger sorts by `publishedAt` client-side.
- **Workspace-filtered lists are ordered by `scheduledFor`**, so the trigger filters workspace and
  account client-side instead of passing `workspaceId`.
- **No "new draft" or "post failed" trigger** would be reliable for the same reasons
  (`status=failed` exists but with the same ordering caveat).
