import type { NextRequest } from 'next/server';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { runApiV1Request, type ApiV1RequestContext } from './request-context';

/**
 * Every `/api/v1/*` handler is exported through this, so each call leaves one
 * `api_request` event.
 *
 * Before it, the REST API recorded `api_key_first_used` once per key and a
 * `lastUsedAt` throttled to the hour, so "how is this person using the API"
 * had no answer: nothing could say whether a scheduled post came through the
 * API.
 *
 * `endpoint` is the route template (`GET /v1/posts/{postId}`), never the
 * concrete path, so events group by endpoint rather than by post id.
 * `api-request-analytics.test.ts` holds every route file to its own template.
 *
 * Only authenticated calls are recorded. A request with no valid key has no
 * owner to attribute it to, and the endpoint is public, so those would be
 * scanner traffic under an anonymous id; the 401 still answers as before.
 */
export function withApiRequestAnalytics<A extends [NextRequest, ...unknown[]], R extends Response>(
  endpoint: string,
  handler: (...args: A) => Promise<R>,
): (...args: A) => Promise<R> {
  // The handler's own parameter list, unchanged: some take `{ params }`,
  // some only the request, and Next.js type-checks each route's exports.
  return async (...args) => {
    const requestContext: ApiV1RequestContext = {};
    const started = Date.now();
    const response = await runApiV1Request(requestContext, () => handler(...args));
    await captureApiRequest(endpoint, requestContext, response, Date.now() - started);
    return response;
  };
}

async function captureApiRequest(
  endpoint: string,
  context: ApiV1RequestContext,
  response: Response,
  durationMs: number,
): Promise<void> {
  const principal = context.principal;
  if (!principal) return;
  try {
    await captureServer(
      principal.ownerId,
      EVENTS.API_REQUEST,
      {
        endpoint,
        status: response.status,
        ok: response.ok,
        error_code: response.ok ? null : await errorCode(response),
        key_id: principal.keyId,
        duration_ms: durationMs,
      },
      undefined,
      { surface: 'api' },
    );
  } catch (error) {
    // error-reporting: log-only — analytics on a request that already has its
    // answer; failing here must not change the response.
    console.warn('[api-v1] api_request capture failed', error);
  }
}

/** `error.code` from the v1 envelope (`errors.ts`), read from a clone so the body still streams. */
async function errorCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.clone().json()) as { error?: { code?: unknown } };
    return typeof body?.error?.code === 'string' ? body.error.code : null;
  } catch {
    // error-reporting: log-only — a non-JSON error body simply has no code.
    return null;
  }
}
