import { AsyncLocalStorage } from 'node:async_hooks';
import type { ApiKeyPrincipal } from '@/lib/api-keys/types';

/**
 * What one `/api/v1/*` request has learned about itself, for analytics.
 *
 * Request-scoped rather than passed down, because the facts arrive in places
 * that do not share a call chain: `authenticateApiV1` learns which key is
 * calling, `withApiRequestAnalytics` learns the status, and `captureServer` —
 * reached from deep inside `createPosts` or `schedulePost` — needs to know it
 * is running on the API's behalf so `post_scheduled` reads `surface: api`
 * instead of `app`. Threading a parameter through every one of those would
 * touch the engine the web and MCP share, to carry a label.
 *
 * Kept free of imports beyond the key type: `server-analytics.ts` reads it, and
 * anything heavier here would pull into every server bundle that captures.
 */
export interface ApiV1RequestContext {
  /** Set once the key verified, even when the request is then refused (403, 429). */
  principal?: ApiKeyPrincipal;
}

const storage = new AsyncLocalStorage<ApiV1RequestContext>();

export function runApiV1Request<T>(context: ApiV1RequestContext, fn: () => T): T {
  return storage.run(context, fn);
}

/** The current `/api/v1` request, or undefined anywhere else. */
export function currentApiV1Request(): ApiV1RequestContext | undefined {
  return storage.getStore();
}

export function noteApiV1Principal(principal: ApiKeyPrincipal): void {
  const context = storage.getStore();
  if (context) context.principal = principal;
}
