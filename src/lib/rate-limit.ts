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
 * Give one hit back to `key`'s current window: the call it was counted for
 * should not count after all (a URL fetch that stored a file). A no-op once
 * the window has rolled over.
 */
export function releaseRateLimit(key: string): void {
  const existing = windows.get(key);
  if (existing && existing.resetAt > Date.now() && existing.count > 0) existing.count -= 1;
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
 * Our own load balancer's forwarding-rule IPs. Google's LB appends
 * "<client>, <forwarding rule IP>" to the chain, so this address always sits
 * right of the client. prd's is 35.244.176.104 (the infrastructure repo); extra
 * ones can be added with `TRUSTED_PROXY_IPS` (comma-separated).
 */
const FORWARDING_RULE_IPS = new Set(
  ['35.244.176.104', ...(process.env.TRUSTED_PROXY_IPS ?? '').split(',')].map((s) => s.trim()).filter(Boolean),
);

/** IPv4 ranges that are never a client: private, loopback, Google's LB proxies and health checkers. */
const TRUSTED_V4: ReadonlyArray<[string, number]> = [
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['127.0.0.0', 8],
  ['35.191.0.0', 16],
  ['130.211.0.0', 22],
];

function v4(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const o = m.slice(1).map(Number);
  if (o.some((n) => n > 255)) return null;
  return ((o[0] << 24) | (o[1] << 16) | (o[2] << 8) | o[3]) >>> 0;
}

function isTrustedHop(raw: string): boolean {
  const ip = raw.replace(/^::ffff:/i, '');
  if (FORWARDING_RULE_IPS.has(ip)) return true;
  const n = v4(ip);
  if (n !== null) {
    return TRUSTED_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === ((v4(base) ?? 0) & mask);
    });
  }
  const lower = ip.toLowerCase();
  return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd');
}

/**
 * Read the caller's IP from the proxy chain.
 *
 * `x-forwarded-for` is a list the client can start: whatever it sends comes
 * first, and Google's load balancer appends the real client and its own
 * forwarding-rule IP after it, plus any Google proxy hops. So the client is
 * the RIGHTMOST entry that is not one of ours or Google's. Reading the first
 * entry, as this used to, let anyone pick their own rate-limit bucket by
 * sending the header.
 *
 * Returns null when no header is present, which the caller must treat as
 * "cannot identify" rather than as one shared bucket — collapsing every
 * unidentified caller into a single key would let one of them lock out all
 * the others.
 */
export function callerIp(headers: Headers): string | null {
  const chain = (headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (let i = chain.length - 1; i >= 0; i--) {
    if (!isTrustedHop(chain[i])) return chain[i];
  }
  if (chain.length > 0) return chain[0];
  return headers.get('x-real-ip')?.trim() || null;
}

/** Test seam: drops all tracked windows. */
export function __resetRateLimitForTests(): void {
  windows.clear();
}
