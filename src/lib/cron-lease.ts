import { randomUUID } from 'crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';

/**
 * A single-run guard for a scheduled job: one Firestore document per job in
 * `cron_leases`, claimed in a transaction.
 *
 * A scheduler retry or a duplicate delivery can start a second run of the same
 * job while the first is still working. For a job that refreshes OAuth tokens
 * that is harmful, not just wasteful: a network that rotates refresh tokens
 * accepts the first call and refuses the second, and the refusal marks a
 * working connection as needing reconnection.
 *
 * The lease expires on its own after `ttlMs`, so a run that crashed before
 * releasing it does not block the next night. Release only clears a lease this
 * run still holds, so a run that outlived its lease cannot free someone else's.
 */
export type CronLease = { runId: string; release: () => Promise<void> };

const COLLECTION = 'cron_leases';

export async function claimCronLease(job: string, ttlMs: number, now: number = Date.now()): Promise<CronLease | null> {
  const db = getAdminDb();
  const ref = db.collection(COLLECTION).doc(job);
  const runId = randomUUID();

  const claimed = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? (snap.data() as { runId?: string; expiresAt?: Timestamp } | undefined) : undefined;
    const heldUntil = data?.expiresAt?.toMillis?.() ?? 0;
    if (data?.runId && heldUntil > now) return false;
    tx.set(ref, {
      runId,
      startedAt: Timestamp.fromMillis(now),
      expiresAt: Timestamp.fromMillis(now + ttlMs),
    });
    return true;
  });
  if (!claimed) return null;

  return {
    runId,
    release: async () => {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists && (snap.data() as { runId?: string } | undefined)?.runId === runId) tx.delete(ref);
      });
    },
  };
}
