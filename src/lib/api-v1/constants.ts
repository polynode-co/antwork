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
