/**
 * A fixed-window rate limiter held in this instance's memory.
 *
 * Scope, stated plainly because it decides what this is good for: the counter
 * lives in one Cloud Run instance's heap. Two instances do not share it, and a
 * cold start resets it. So the real ceiling is `limit × instances`, and a
 * determined attacker who can force scale-out gets more than `limit`.
 *
 * That is deliberate. The alternative — a Firestore counter per request — bills
 * a read and a write for every hit including the ones being rejected, which
 * makes a flood *more* expensive rather than less. A limiter whose failure mode is "the spammer pays nothing
 * and we pay per rejection" is worse than no limiter.
 *
 * Use this to blunt casual abuse of a public endpoint, alongside cheaper checks
 * that need no state at all (a honeypot field, a minimum fill time). Do not use
 * it where the limit is a security boundary or a billing control.
 */

type Window = { count: number; resetAt: number };

/**
 * Bounded so a flood of unique keys cannot grow the heap without limit — the
 * map is the thing an attacker controls the size of. At the cap the oldest
 * windows are dropped, which can forgive a caller early; that is the right
 * direction to fail for a contact form.
 */
const MAX_TRACKED_KEYS = 10_000;

const windows = new Map<string, Window>();

export interface RateLimitResult {
  /** False when the caller has spent its budget for the current window. */
  allowed: boolean;
  /** Calls left in this window, after counting the current one. */
  remaining: number;
  /** Seconds until the window resets. Suitable for `Retry-After`. */
  retryAfterSeconds: number;
}

/**
 * Count one call against `key` and say whether it is allowed.
 *
 * @param key      Caller identity. An IP, or an IP plus a route name.
 * @param limit    Calls permitted per window.
 * @param windowMs Window length in milliseconds.
 */
export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const existing = windows.get(key);

  if (!existing || existing.resetAt <= now) {
    evictIfFull();
    windows.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: Math.ceil(windowMs / 1000) };
  }

  existing.count += 1;
  const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));

  if (existing.count > limit) {
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  return { allowed: true, remaining: limit - existing.count, retryAfterSeconds };
}

/**
 * Drop expired windows, then oldest-first if that was not enough.
 *
 * Runs only when the map is at the cap, so the common path stays O(1).
 */
function evictIfFull(): void {
  if (windows.size < MAX_TRACKED_KEYS) return;

  const now = Date.now();
  for (const [key, window] of windows) {
    if (window.resetAt <= now) windows.delete(key);
  }

  // Map iterates in insertion order, so this drops the least recently created.
  while (windows.size >= MAX_TRACKED_KEYS) {
    const oldest = windows.keys().next();
    if (oldest.done) break;
    windows.delete(oldest.value);
  }
}

/**
 * Read the caller's IP from the proxy chain.
 *
 * Cloud Run sits behind the load balancer, so `x-forwarded-for` is a list and
 * the client is the FIRST entry; later entries are our own hops. Returns null
 * when no header is present, which the caller must treat as "cannot identify"
 * rather than as one shared bucket — collapsing every unidentified caller into
 * a single key would let one of them lock out all the others.
 */
export function callerIp(headers: Headers): string | null {
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return headers.get('x-real-ip')?.trim() || null;
}

/** Test seam: drops all tracked windows. */
export function __resetRateLimitForTests(): void {
  windows.clear();
}
