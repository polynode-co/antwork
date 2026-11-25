import { CommentsPlatformError, type CommentsErrorKind } from '@/lib/comments/types';

/**
 * What the Instagram, Facebook and Threads comment adapters share: reading a
 * Graph API error as the kind the comments service branches on, and one
 * fetch that throws it.
 *
 * Meta answers nearly every error with HTTP 400 and puts the meaning in
 * `error.code` (https://developers.facebook.com/docs/graph-api/guides/error-handling):
 *
 *   190, 102            the token is dead or revoked: reconnect (`auth`)
 *   10, 200-299         the token works but lacks a permission, here the
 *                       comment one asked only since 2026-10-28: reconnect
 *                       for `scopes` (`permission`)
 *   4, 17, 32, 613      rate limits (`rate_limited`)
 *   100 + subcode 33    the object is gone or not visible (`not_found`)
 *   1, 2                Meta's own transient failures (`unavailable`)
 */

interface GraphErrorBody {
  error?: { message?: string; type?: string; code?: number; error_subcode?: number };
}

const RATE_LIMIT_CODES = new Set([4, 17, 32, 613]);

function graphErrorOf(body: string): GraphErrorBody['error'] {
  try {
    return (JSON.parse(body) as GraphErrorBody).error;
  } catch {
    // error-reporting: log-only — a body that is not JSON is read by its status
    return undefined;
  }
}

export function metaErrorKind(status: number, body: string): CommentsErrorKind {
  const err = graphErrorOf(body);
  const code = err?.code;
  const message = (err?.message ?? body).toLowerCase();
  if (code === 190 || code === 102) return 'auth';
  if (code === 10 || (code !== undefined && code >= 200 && code <= 299)) return 'permission';
  if (code !== undefined && RATE_LIMIT_CODES.has(code)) return 'rate_limited';
  if (code === 100 && err?.error_subcode === 33) return 'not_found';
  if (code === 1 || code === 2) return 'unavailable';
  if (/permission/.test(message) && status !== 404) return 'permission';
  if (status === 401) return 'auth';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'unavailable';
  return 'rejected';
}

/**
 * One Graph call. A failure throws `CommentsPlatformError` with Meta's kind;
 * a missing permission carries `scopes`, what a reconnect has to grant.
 */
export async function metaGraphCall<T>(
  platform: 'instagram' | 'facebook' | 'threads',
  url: string,
  scopes: readonly string[],
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  if (res.ok) return (await res.json()) as T;
  const body = await res
    .text()
    // error-reporting: log-only — an unreadable error body still answers with the status below.
    .catch(() => '');
  const kind = metaErrorKind(res.status, body);
  if (kind === 'rejected') {
    // Meta's code tells one 400 from another (#3387); the message can carry ids, so it is left out.
    const err = graphErrorOf(body);
    console.warn(
      `[comments] ${platform} Graph refusal: HTTP ${res.status}, code ${err?.code ?? 'none'}, subcode ${err?.error_subcode ?? 'none'}, type ${err?.type ?? 'none'}`,
    );
  }
  throw new CommentsPlatformError(platform, kind, res.status, body.slice(0, 300), kind === 'permission' ? scopes : undefined);
}

/** Meta's `2026-10-28T10:00:00+0000` stamps as ISO, or null. */
export function isoOf(stamp: string | undefined): string | null {
  if (!stamp) return null;
  const d = new Date(stamp.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
