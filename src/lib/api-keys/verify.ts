import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import crypto from 'crypto';
import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { hashApiKeySecret } from './mint';
import {
  API_KEYS_COLLECTION,
  parseApiKey,
  type ApiKeyPrincipal,
  type ApiKeyScope,
  type ApiKeyVerification,
} from './types';

/**
 * Verify a bearer API key.
 *
 * One `get()` by document ID, never a query: the key ID is the public half of
 * the token *and* the document ID, so there is no index to maintain and no
 * collection scan on the hot path.
 */

/** What the cache holds. Carries the hash; the returned principal never does. */
type CachedPrincipal = ApiKeyPrincipal & { hash: string };

interface CacheEntry {
  expiresAt: number;
  principal: CachedPrincipal | null;
  /** Wall-clock of the last `lastUsedAt` write, to throttle it. */
  usageWrittenAt: number;
}

/**
 * Per-instance, 60 seconds.
 *
 * Without it every API call is a Firestore read, and the free tier is 50K reads
 * a day — a key doing 10K calls would spend a fifth of it proving itself.
 *
 * **The cost is that a revoked key keeps working for up to 60 seconds on an
 * instance that already has it hot.** Every other instance refuses it at once.
 * That is the trade, and it is still far tighter than the 5-minute stateless
 * access tokens the MCP server issues, which cannot be revoked before they
 * expire at all. If a leaked key ever has to die instantly, drop this TTL
 * rather than adding a revocation list.
 */
const CACHE_TTL_MS = 60_000;

/** At most one `lastUsedAt` write per key per hour, per instance. */
const USAGE_WRITE_INTERVAL_MS = 60 * 60 * 1000;

/** Bounded, so a flood of bogus key IDs cannot grow the map without limit. */
const MAX_CACHE_ENTRIES = 5_000;

const cache = new Map<string, CacheEntry>();

/** Test seam, and what to call if a key is ever revoked in anger. */
export function clearApiKeyCache(): void {
  cache.clear();
}

function remember(keyId: string, principal: CachedPrincipal | null): CacheEntry {
  if (cache.size >= MAX_CACHE_ENTRIES) cache.clear();
  const entry: CacheEntry = { expiresAt: Date.now() + CACHE_TTL_MS, principal, usageWrittenAt: 0 };
  cache.set(keyId, entry);
  return entry;
}

/**
 * Constant-time compare of two hex digests.
 *
 * Both sides are sha256 hex so the lengths always match, but the guard stays:
 * `timingSafeEqual` throws on a length mismatch, and a stored hash that is
 * empty or truncated would turn a failed lookup into a 500.
 */
function digestsMatch(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function stripHash(principal: CachedPrincipal): ApiKeyPrincipal {
  const { keyId, ownerId, scopes } = principal;
  return { keyId, ownerId, scopes };
}

export async function verifyApiKey(token: string | null | undefined): Promise<ApiKeyVerification> {
  if (!token) return { ok: false, reason: 'missing' };

  const parsed = parseApiKey(token);
  if (!parsed) return { ok: false, reason: 'malformed' };

  const cached = cache.get(parsed.keyId);
  if (cached && cached.expiresAt > Date.now()) {
    if (!cached.principal) return { ok: false, reason: 'unknown' };

    // The secret is still checked on every call. The cache holds the record,
    // not a decision — otherwise a valid key ID with the wrong secret would be
    // waved through for a minute.
    if (!digestsMatch(hashApiKeySecret(parsed.secret), cached.principal.hash)) {
      return { ok: false, reason: 'unknown' };
    }
    maybeRecordUsage(parsed.keyId, cached);
    return { ok: true, principal: stripHash(cached.principal) };
  }

  const snap = await getAdminDb().collection(API_KEYS_COLLECTION).doc(parsed.keyId).get();
  if (!snap.exists) {
    // Negative results are cached too, so a scripted sweep costs one read per
    // distinct ID per minute rather than one per request.
    remember(parsed.keyId, null);
    return { ok: false, reason: 'unknown' };
  }

  const data = snap.data() as Record<string, unknown>;
  const hash = String(data.hash ?? '');

  if (!digestsMatch(hashApiKeySecret(parsed.secret), hash)) {
    // Deliberately NOT cached as a negative: the ID is real, and caching it
    // would let one wrong guess lock the legitimate holder out for a minute.
    return { ok: false, reason: 'unknown' };
  }

  if (data.revokedAt) {
    remember(parsed.keyId, null);
    return { ok: false, reason: 'revoked' };
  }

  const ownerId = String(data.ownerId ?? '');
  if (await isOwnerDisabled(ownerId)) {
    // Treated exactly like a revoked key: disabling the Firebase user is the
    // one switch that must cut every credential they hold. Without this, a
    // disabled user's key kept working until it was revoked by hand.
    remember(parsed.keyId, null);
    return { ok: false, reason: 'revoked' };
  }

  const principal: CachedPrincipal = {
    keyId: parsed.keyId,
    ownerId,
    scopes: Array.isArray(data.scopes) ? (data.scopes as ApiKeyScope[]) : [],
    hash,
  };

  maybeRecordUsage(parsed.keyId, remember(parsed.keyId, principal));
  if (!data.lastUsedAt && !data.firstUsedAt) {
    await recordFirstUse(parsed.keyId, principal.ownerId);
  }
  return { ok: true, principal: stripHash(principal) };
}

/**
 * Whether the key's owner is disabled (or deleted) in Firebase Auth.
 *
 * Runs only on a cache miss, so at most once a minute per key per instance.
 * Fails open on an Auth outage — refusing every key then would take the whole
 * REST API down for something that is not the caller's fault.
 */
async function isOwnerDisabled(ownerId: string): Promise<boolean> {
  if (!ownerId) return true;
  try {
    const user = await getAdminAuth().getUser(ownerId);
    return user.disabled;
  } catch (error) {
    // error-reporting: log-only — a missing user is an answer, and any other
    // failure is a transient Auth lookup where failing open is deliberate.
    if ((error as { code?: string })?.code === 'auth/user-not-found') return true;
    console.warn('[api-keys] owner disabled-check failed', error);
    return false;
  }
}

/**
 * `api_key_first_used`, exactly once per key.
 *
 * The first request a key authenticates is the real signal that someone built
 * against the REST API — creating a key is only intent. A transaction claims
 * `firstUsedAt` so several instances racing on a brand-new key emit one event.
 * Reached only on a cache miss for a never-used key, so it costs nothing on the
 * hot path; best-effort, because analytics must never fail authentication.
 */
async function recordFirstUse(keyId: string, ownerId: string): Promise<void> {
  try {
    const ref = getAdminDb().collection(API_KEYS_COLLECTION).doc(keyId);
    const claimed = await getAdminDb().runTransaction(async (tx) => {
      const fresh = await tx.get(ref);
      if (!fresh.exists || fresh.get('firstUsedAt')) return false;
      tx.update(ref, { firstUsedAt: Timestamp.now() });
      return true;
    });
    if (claimed && ownerId) {
      await captureServer(ownerId, EVENTS.API_KEY_FIRST_USED, {});
    }
  } catch (error) {
    // error-reporting: log-only — a missed analytics event on a request that
    // authenticated fine.
    console.warn('[api-keys] first-use capture failed:', error);
  }
}

/**
 * Best-effort `lastUsedAt`, throttled to once an hour per instance.
 *
 * A write on every request would double the cost of the hot path and add a
 * failure mode to authentication, all to power a "last used" column. Throttled
 * and unawaited, it is approximate by construction — which is what the field is
 * documented as.
 */
function maybeRecordUsage(keyId: string, entry: CacheEntry): void {
  const now = Date.now();
  if (now - entry.usageWrittenAt < USAGE_WRITE_INTERVAL_MS) return;
  entry.usageWrittenAt = now;

  void getAdminDb()
    .collection(API_KEYS_COLLECTION)
    .doc(keyId)
    .update({ lastUsedAt: Timestamp.now() })
    // error-reporting: log-only — a best-effort timestamp nobody makes a
    // decision from; failing the request over it would be strictly worse.
    .catch(() => undefined);
}
