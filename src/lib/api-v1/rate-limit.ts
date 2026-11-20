import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp, FieldValue } from 'firebase-admin/firestore';
import { rateLimit } from '@/lib/rate-limit';

/**
 * Per-key rate limiting, and the usage counter behind it.
 *
 * `src/lib/rate-limit.ts` argues against Firestore counters, correctly, and its
 * argument does not transfer here. It is about anonymous traffic: "the spammer
 * pays nothing and we pay per rejection". An API-key request is authenticated
 * *before* it is counted and the caller has a card on file, so the economics
 * invert — and its own in-process counter, which lives in one Cloud Run
 * instance's heap, is useless as a real ceiling across several instances.
 *
 * So two layers:
 *
 * 1. **Burst**, in process, reusing that same limiter. Free, imprecise, and
 *    enough to shed a runaway loop without a round trip. Its real ceiling is
 *    `limit x instances`, which is stated rather than pretended away.
 * 2. **Daily**, in Firestore. `FieldValue.increment` is **one write and zero
 *    reads** per call; the total is read once a minute per instance and cached.
 *    At 10K calls a day that is well under a dollar a month, against a free
 *    tier of 50K reads that a per-call read would consume a fifth of.
 *
 * **This is a limit, not a meter.** Nothing bills from it. That distinction is
 * what makes the approximation acceptable: an overcounting limiter causes a
 * false 429, which is annoying; an overcounting meter causes a wrong invoice,
 * which is not survivable. Usage billing, if it ever happens, needs the
 * idempotency ledger, not this.
 *
 * No Redis. Memorystore is a standing monthly cost plus a VPC connector plus a
 * new failure mode, for a limit that is approximate by design.
 */

export const USAGE_COLLECTION = 'api_usage';

/** Generous. It exists to catch a runaway loop, not to ration normal use. */
export const DAILY_CALL_LIMIT = 10_000;

/** Per key, per instance. See the caveat above about the real ceiling. */
export const BURST_PER_MINUTE = 120;

/** How long a cached daily total is trusted before it is re-read. */
const USAGE_CACHE_TTL_MS = 60_000;

const MAX_CACHE_ENTRIES = 5_000;

interface UsageEntry {
  day: string;
  /** Last value read from Firestore. */
  stored: number;
  /** Increments this instance has issued since that read. */
  pending: number;
  fetchedAt: number;
}

const usage = new Map<string, UsageEntry>();

/** Test seam. */
export function clearApiUsageCache(): void {
  usage.clear();
}

export interface RateLimitVerdict {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** When the window the caller just hit rolls over. */
  resetAt: Date;
  retryAfterSeconds: number;
  scope: 'burst' | 'daily' | 'ok';
}

function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function nextUtcMidnight(now: Date): Date {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return next;
}

function docIdFor(keyId: string, day: string): string {
  return `${keyId}_${day}`;
}

async function dailyTotal(keyId: string, day: string, now: Date): Promise<UsageEntry> {
  const cached = usage.get(keyId);
  if (cached && cached.day === day && now.getTime() - cached.fetchedAt < USAGE_CACHE_TTL_MS) {
    return cached;
  }

  let stored = 0;
  try {
    const snap = await getAdminDb().collection(USAGE_COLLECTION).doc(docIdFor(keyId, day)).get();
    const value = snap.exists ? (snap.data() as Record<string, unknown>).count : 0;
    stored = typeof value === 'number' ? value : 0;
  } catch {
    // error-reporting: log-only — a failed read of a fair-use counter must not
    // fail the request it is counting. Falling back to the cached total, or to
    // zero, errs toward serving the customer rather than refusing them.
    stored = cached?.day === day ? cached.stored : 0;
  }

  if (usage.size >= MAX_CACHE_ENTRIES) usage.clear();
  const entry: UsageEntry = { day, stored, pending: 0, fetchedAt: now.getTime() };
  usage.set(keyId, entry);
  return entry;
}

/**
 * Check both windows and count the call.
 *
 * Counts the call it is about to allow, not the one it refused: a rejected
 * request did no work and should not push the caller further over.
 */
export async function checkApiRateLimit(keyId: string): Promise<RateLimitVerdict> {
  const now = new Date();

  const burst = rateLimit(`apiv1:${keyId}`, BURST_PER_MINUTE, 60_000);
  if (!burst.allowed) {
    return {
      allowed: false,
      limit: BURST_PER_MINUTE,
      remaining: 0,
      resetAt: new Date(now.getTime() + burst.retryAfterSeconds * 1000),
      retryAfterSeconds: burst.retryAfterSeconds,
      scope: 'burst',
    };
  }

  return countDailyCalls(keyId, 1, now);
}

/**
 * The daily half: check the ceiling and count `calls` against it.
 *
 * `checkApiRateLimit` counts one REST call at a time. The MCP door counts
 * the calls an agent instance admitted while its cached verdict was fresh, in
 * one increment (`POST /api/internal/api-keys/[keyId]/usage`), so a key has one
 * daily budget whichever door it uses. Refused when the day's total has
 * already reached the ceiling; a refusal counts nothing.
 */
export async function countDailyCalls(keyId: string, calls: number, now: Date = new Date()): Promise<RateLimitVerdict> {
  const day = utcDay(now);
  const entry = await dailyTotal(keyId, day, now);
  const used = entry.stored + entry.pending;
  const resetAt = nextUtcMidnight(now);

  if (used >= DAILY_CALL_LIMIT) {
    return {
      allowed: false,
      limit: DAILY_CALL_LIMIT,
      remaining: 0,
      resetAt,
      retryAfterSeconds: Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000)),
      scope: 'daily',
    };
  }

  entry.pending += calls;
  void getAdminDb()
    .collection(USAGE_COLLECTION)
    .doc(docIdFor(keyId, day))
    .set(
      {
        keyId,
        day,
        count: FieldValue.increment(calls),
        // Declared in `firestore.indexes.json` as a TTL field. A policy set
        // with gcloud alone breaks the next firestore deploy.
        expiresAt: Timestamp.fromDate(
          new Date(now.getTime() + 35 * 24 * 60 * 60 * 1000),
        ),
      },
      { merge: true },
    )
    // error-reporting: log-only — an uncounted call under-reports a fair-use
    // ceiling. Failing the request over the bookkeeping would be worse than
    // the undercount.
    .catch(() => undefined);

  return {
    allowed: true,
    limit: DAILY_CALL_LIMIT,
    remaining: Math.max(0, DAILY_CALL_LIMIT - (used + calls)),
    resetAt,
    retryAfterSeconds: 0,
    scope: 'ok',
  };
}

/**
 * The headers, on every answer rather than only on a 429.
 *
 * A client that can only discover its budget by exhausting it will exhaust it.
 */
export function rateLimitHeaders(verdict: RateLimitVerdict | undefined): Record<string, string> {
  if (!verdict) return {};
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(verdict.limit),
    'X-RateLimit-Remaining': String(verdict.remaining),
    'X-RateLimit-Reset': String(Math.floor(verdict.resetAt.getTime() / 1000)),
  };
  if (!verdict.allowed) headers['Retry-After'] = String(verdict.retryAfterSeconds);
  return headers;
}

/**
 * The per-minute refusal's message: the limit, and how long to wait.
 *
 * The header has always carried the wait, but scripts, no-code tools and
 * AI-written loops read the body, and a loop that ignores the header keeps
 * calling at the same rate through these refusals (#3095), so the
 * body says it too, with the same number `Retry-After` carries. At least one
 * second: "retry in 0 seconds" reads as "retry now", which is the loop this is
 * meant to stop.
 */
export function burstLimitMessage(verdict: Pick<RateLimitVerdict, 'limit' | 'retryAfterSeconds'>): string {
  const seconds = Math.max(1, Math.ceil(verdict.retryAfterSeconds));
  // The way out, not only the wait: a caller sending one request per post
  // meets this limit long before one using a batch endpoint (#3096).
  return (
    `Too many requests. This key allows ${verdict.limit} per minute; retry in ${seconds} ${seconds === 1 ? 'second' : 'seconds'} (also in the \`Retry-After\` header). ` +
    'If you send one request per post, use a batch endpoint instead: it takes many posts and counts as one request (https://antwork.io/docs/api/batch).'
  );
}
