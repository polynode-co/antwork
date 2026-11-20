/**
 * How many posts one `/api/v1` batch call takes (#3096).
 *
 * The same bounds as the MCP tools that do the same thing, so a user meets one
 * limit whichever way they come in. `api-v1-batch-limits.test.ts` holds each to
 * its twin in `agent-service/app/mcp/server.py`, and the docs pages print these
 * constants rather than a typed number, so neither can drift.
 *
 * No imports: the docs pages and the tests read it as plain data.
 */

/** `GET /posts?ids=`: MCP `get_post(post_ids=…)`, `_MAX_BATCH_READ`. */
export const MAX_BATCH_READ = 25;

/**
 * `GET /posts/comments?ids=`: MCP `get_post(post_ids=…, include_comments=True)`,
 * `_COMMENTS_MAX_POSTS`. Lower than a plain read because every post is a live
 * read of its network.
 */
export const MAX_BATCH_COMMENTS = 5;

/**
 * `POST /posts/schedule`, in both its forms: MCP `schedule_post(schedules=…)`,
 * `_MAX_SCHEDULES`. (MCP's `post_ids` form takes 10 because it shares the
 * publish path, which waits on the platform; a schedule waits on nothing, and
 * `postIds` here is `schedules` with one time, so it takes the same 25.)
 */
export const MAX_BATCH_SCHEDULE = 25;

/**
 * `POST /posts/publish`: MCP `publish_post(post_ids=…)`, `_MAX_CAMPAIGN_POSTS`,
 * and the campaign sends' own bound (`MAX_CAMPAIGN_POSTS` in `send.ts`).
 */
export const MAX_BATCH_PUBLISH = 10;

/**
 * `POST /posts/unschedule`, `PATCH /posts` and `POST /posts/delete`: MCP
 * `update_post(post_ids=… | updates=…)` and `delete_post(post_ids=…)`,
 * `_MAX_BULK_UPDATE`.
 */
export const MAX_BATCH_CHANGE = 50;

/**
 * `PUT /posts/media`: MCP `attach_media(updates=…)`, `_MAX_ATTACH_UPDATES`.
 * Lower than the other changes because every entry checks its files against
 * the workspace's media library.
 */
export const MAX_BATCH_MEDIA = 25;
