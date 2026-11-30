import { NextResponse } from 'next/server';
import { callerIp, rateLimit } from '@/lib/rate-limit';

export interface IpLimit {
  /** Calls one IP may make per window. */
  count: number;
  windowMs: number;
}

/**
 * Count one call from the caller's IP against `scope` and answer the 429 when
 * the IP has spent its budget, or null to go on.
 *
 * For public routes with no user to key on. The limiter is per instance
 * (`rate-limit.ts` says why), so this blunts a flood from one address; it is
 * not a security boundary. A caller with no IP in the headers is not limited:
 * one shared bucket for every unidentified caller would let one of them lock
 * out the rest.
 */
export function limitByIp(
  headers: Headers,
  scope: string,
  limit: IpLimit,
  answer: {
    /** The 429's JSON body. */
    body?: Record<string, unknown>;
    /** Extra headers on the 429, such as the proxies' `SERVED_MEDIA_HEADERS`. */
    headers?: Readonly<Record<string, string>>;
  } = {},
): NextResponse | null {
  const ip = callerIp(headers);
  if (!ip) return null;
  const verdict = rateLimit(`${scope}:${ip}`, limit.count, limit.windowMs);
  if (verdict.allowed) return null;
  return NextResponse.json(answer.body ?? { error: 'rate_limited' }, {
    status: 429,
    headers: { ...answer.headers, 'Retry-After': String(verdict.retryAfterSeconds) },
  });
}
