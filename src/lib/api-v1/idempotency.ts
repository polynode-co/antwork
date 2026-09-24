import crypto from 'crypto';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';

/**
 * Idempotency for the mutating `/api/v1` routes.
 *
 * Mandatory, not polish. A publishing API whose caller retries a timed-out
 * request and gets a second LinkedIn post has committed the most visible
 * failure available to it, and every HTTP client in existence retries.
 *
 * The guarantee is narrow and deliberately so: **a completed create is never
 * performed twice for the same key.** Validation failures are not recorded —
 * they are deterministic and cheap to repeat, so a replayed bad request simply
 * fails the same way again. Recording them would mean a caller who fixed their
 * key rotation still could not retry a request that had never created
 * anything.
 *
 * `beginIdempotent` is a transaction, so two concurrent identical requests do
 * not both proceed: the second sees `in_progress` and is told to wait.
 *
 * This collection is also the ledger `terraform/app/stripe.tf` says the repo
 * does not have — the reason it avoided Stripe meter events, which are
 * append-only and so double-count under duplicate webhook delivery. Nothing
 * here depends on that today; it is worth knowing when usage billing is
 * reconsidered.
 */

export const IDEMPOTENCY_COLLECTION = 'idempotency_keys';

/** Long enough to cover any client's retry schedule, short enough to expire. */
const TTL_HOURS = 24;

export interface StoredResponse {
  status: number;
  body: unknown;
}

export type IdempotencyOutcome =
  /** Nothing has been done under this key. Carry on, then call `completeIdempotent`. */
  | { kind: 'proceed'; docId: string }
  /** The same request already completed. Return this response verbatim. */
  | { kind: 'replay'; response: StoredResponse }
  /** The same request is in flight right now, on this or another instance. */
  | { kind: 'in_flight' }
  /** This key was used for a DIFFERENT request body. */
  | { kind: 'mismatch' };

/**
 * A stable hash of the request body, used to tell "the same request again" from
 * "a different request under a recycled key".
 *
 * Deliberately NOT called a fingerprint: in this repo that word means a PostHog
 * error-grouping key, it has a rule of its own in CLAUDE.md, and
 * `fingerprint-stability.test.ts` enforces that rule by property name.
 *
 * Keys are sorted before hashing, so a client that serialises the same object
 * in a different field order is not accused of reusing its key. Stripe hashes
 * the raw body and is stricter; being kinder costs nothing and avoids a
 * confusing 422.
 */
export function hashRequestBody(body: unknown): string {
  return crypto.createHash('sha256').update(canonical(body)).digest('hex');
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

/** Scoped to the owner, so two customers cannot collide on `"1"`. */
function docIdFor(ownerId: string, key: string): string {
  return crypto.createHash('sha256').update(`${ownerId}:${key}`).digest('hex');
}

export async function beginIdempotent(
  ownerId: string,
  key: string,
  requestHash: string,
): Promise<IdempotencyOutcome> {
  const adminDb = getAdminDb();
  const docId = docIdFor(ownerId, key);
  const ref = adminDb.collection(IDEMPOTENCY_COLLECTION).doc(docId);

  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);

    if (!snap.exists) {
      const now = new Date();
      tx.set(ref, {
        ownerId,
        requestHash,
        status: 'in_progress',
        createdAt: Timestamp.fromDate(now),
        expiresAt: Timestamp.fromDate(
          new Date(now.getTime() + TTL_HOURS * 60 * 60 * 1000),
        ),
      });
      return { kind: 'proceed', docId } as IdempotencyOutcome;
    }

    const data = snap.data() as Record<string, unknown>;

    // Checked before the status, because reusing a key for a different body is
    // a client bug either way and saying so beats replaying the wrong answer.
    if (data.requestHash !== requestHash) return { kind: 'mismatch' } as IdempotencyOutcome;

    if (data.status === 'complete') {
      return {
        kind: 'replay',
        response: (data.response as StoredResponse) ?? { status: 202, body: {} },
      } as IdempotencyOutcome;
    }

    return { kind: 'in_flight' } as IdempotencyOutcome;
  });
}

export async function completeIdempotent(docId: string, response: StoredResponse): Promise<void> {
  await getAdminDb()
    .collection(IDEMPOTENCY_COLLECTION)
    .doc(docId)
    .update({ status: 'complete', response });
}

/**
 * Drop the lock after an unexpected throw.
 *
 * Without this an internal error would leave the key `in_progress` for a full
 * day, so the retry the caller is about to send — the correct response to a
 * 500 — answers 409 until tomorrow.
 */
export async function releaseIdempotent(docId: string): Promise<void> {
  await getAdminDb()
    .collection(IDEMPOTENCY_COLLECTION)
    .doc(docId)
    .delete()
    // error-reporting: log-only — the lock expires on its own within 24h, and
    // the failure this is cleaning up after has already been reported.
    .catch(() => undefined);
}
