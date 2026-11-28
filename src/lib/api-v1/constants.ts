/**
 * Public API limits that more than one file has to agree on.
 *
 * Same rule the `/docs/limits` and `/docs/platforms` pages already follow:
 * every number a reader sees is imported from the constant the server
 * enforces, never typed into prose. A docs page quoting a different figure is
 * describing an API we do not serve.
 */

/** Accounts one `POST /api/v1/posts` may target. */
export const MAX_TARGETS_PER_REQUEST = 25;

/** Page size of `GET /api/v1/posts` when `limit` is omitted, and its ceiling. */
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/**
 * Every status a post can be in, and so every value the list filter takes.
 * `pending_approval` is read-only from every surface but the web app's
 * approval: `commitPost` writes it, and only an approval moves it on.
 * `waiting_in_app` is a TikTok video sent to the creator's TikTok app to
 * finish there (`tiktokSettings: {sendToApp: true}`); only the publish worker
 * writes it, and it is never `published`.
 */
export const POST_STATUSES = ['draft', 'scheduled', 'published', 'failed', 'pending_approval', 'waiting_in_app'] as const;

/** URL ingests (`POST /api/v1/media` `{url}`) per key per ten minutes, as the agent's `url_fetch_limiter` per user. */
export const URL_INGEST_PER_WINDOW = 20;
export const URL_INGEST_WINDOW_MS = 10 * 60 * 1000;
