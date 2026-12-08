import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import { routineAlertProps } from './alert-props';
import type { RoutineDoc, RoutineRun } from './routines';

/**
 * The "routines did not run" email, at most once a day per person.
 *
 * Every missed run is still its own `routine_run_missed` / `routine_fire_failed`
 * event (counted, never emailed). The email's workflow triggers on
 * `routine_missed_digest` instead, which the hourly cron captures once per
 * person when at least one of their routines has a miss no digest has listed
 * yet and their last digest is more than {@link MISS_DIGEST_GAP_MS} old. Its
 * properties carry every such routine, so a miss that comes while a digest is
 * not due waits for the next one instead of being lost to the workflow's mask.
 *
 * State: each listed run gets `digestedAt`, and the person's last digest time
 * is `routine_miss_digests/{ownerId}.sentAt` (server-only).
 */

export const MISS_DIGEST_COLLECTION = 'routine_miss_digests';

/**
 * Time between two digests to one person. The workflow's trigger mask holds
 * one person for 24 h, so a digest sent exactly 24 h after the last could land
 * a few seconds inside it and be swallowed after its runs were marked listed.
 * The margin puts the next one on the following hourly tick.
 */
export const MISS_DIGEST_GAP_MS = 24 * 3600_000 + 10 * 60_000;

/**
 * Misses older than this are never listed: the longest a miss waits is one gap
 * plus the callback window that settles `no_callback`, well inside it. It also
 * keeps the first digest from listing months of history no digest marked.
 */
export const MISS_LOOKBACK_MS = 48 * 3600_000;

const MISSED: ReadonlySet<RoutineRun['outcome']> = new Set(['missed', 'no_callback', 'fire_failed']);

/** The reason a run's event carried, before `routineAlertReason` words it. */
export function missReason(run: RoutineRun): string | null {
  if (run.outcome === 'no_callback') return 'no_callback';
  if (run.outcome === 'fire_failed') return run.fireError ?? 'gave_up';
  return run.fireError ?? null;
}

/** Runs that did not happen, inside the lookback, that no digest listed yet. */
export function pendingMisses(runs: readonly RoutineRun[], now: number): RoutineRun[] {
  return runs.filter((r) => MISSED.has(r.outcome) && !r.digestedAt && r.dueAt !== null && r.dueAt >= now - MISS_LOOKBACK_MS);
}

type DigestRoutine = { id: string; doc: Pick<RoutineDoc, 'ownerId' | 'workspaceId' | 'name' | 'cadence' | 'trigger' | 'runs'> };

export interface DigestEntry {
  routine_id: string;
  routine_name: string;
  workspace_id: string;
  ai_name: string;
  reason: string;
  due_label_en: string;
  due_label_es: string;
  /** How many of its due times missed since the last digest; the latest is the one described. */
  missed_count: number;
  due_at: string;
}

/** One entry per routine with pending misses, described by its latest; the most recent miss first. */
export function digestEntries(routines: readonly DigestRoutine[], now: number): DigestEntry[] {
  const entries: Array<{ entry: DigestEntry; dueMs: number }> = [];
  for (const { id, doc } of routines) {
    const pending = pendingMisses(doc.runs ?? [], now);
    if (pending.length === 0) continue;
    const latest = pending.reduce((a, b) => ((b.dueAt as number) > (a.dueAt as number) ? b : a));
    const dueMs = latest.dueAt as number;
    entries.push({
      dueMs,
      entry: {
        routine_id: id,
        workspace_id: doc.workspaceId,
        ...(routineAlertProps(doc, dueMs, missReason(latest)) as Pick<DigestEntry, 'routine_name' | 'ai_name' | 'reason' | 'due_label_en' | 'due_label_es'>),
        missed_count: pending.length,
        due_at: new Date(dueMs).toISOString(),
      },
    });
  }
  return entries.sort((a, b) => b.dueMs - a.dueMs).map((e) => e.entry);
}

/**
 * The `routine_missed_digest` properties. The latest routine's fields are also
 * at the top level, where the one-routine copy reads them; `workspace_id` is
 * where the button opens Autopilot.
 */
export function digestProps(entries: readonly DigestEntry[]): Record<string, unknown> {
  const [first] = entries;
  return {
    routines_count: entries.length,
    routines: entries,
    workspace_id: first.workspace_id,
    routine_id: first.routine_id,
    routine_name: first.routine_name,
    ai_name: first.ai_name,
    reason: first.reason,
    due_label_en: first.due_label_en,
    due_label_es: first.due_label_es,
  };
}

/** Mark the listed runs, so the next digest does not list them again. */
async function markListed(routineId: string, runIds: ReadonlySet<string>, now: number): Promise<void> {
  const db = getAdminDb();
  const ref = db.collection('routines').doc(routineId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const runs = ((snap.data() as RoutineDoc).runs ?? []).map((r) => (runIds.has(r.id) ? { ...r, digestedAt: now } : r));
    tx.update(ref, { runs });
  });
}

/**
 * Capture one digest per person who is due one. `routines` is every active
 * routine as the hourly check left it. Returns how many digests went out.
 */
export async function sendRoutineMissDigests(routines: readonly DigestRoutine[], now: number = Date.now()): Promise<number> {
  const byOwner = new Map<string, DigestRoutine[]>();
  for (const r of routines) byOwner.set(r.doc.ownerId, [...(byOwner.get(r.doc.ownerId) ?? []), r]);

  let sent = 0;
  for (const [ownerId, owned] of byOwner) {
    try {
      const entries = digestEntries(owned, now);
      if (entries.length === 0) continue;
      const stateRef = getAdminDb().collection(MISS_DIGEST_COLLECTION).doc(ownerId);
      const last = ((await stateRef.get()).data() as { sentAt?: number } | undefined)?.sentAt ?? null;
      if (last !== null && now - last < MISS_DIGEST_GAP_MS) continue;

      await captureServer(ownerId, EVENTS.ROUTINE_MISSED_DIGEST, digestProps(entries));
      await stateRef.set({ sentAt: now, routines: entries.length });
      for (const { id, doc } of owned) {
        const ids = new Set(pendingMisses(doc.runs ?? [], now).map((r) => r.id));
        if (ids.size > 0) await markListed(id, ids, now);
      }
      sent++;
    } catch (error) {
      await reportServerError(error, 'cron.routine_miss_digest', { distinctId: ownerId });
    }
  }
  return sent;
}
