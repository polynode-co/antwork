import { randomUUID } from 'crypto';
import { routineAlertProps } from './alert-props';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { log } from '@/lib/log';
import { openSecret } from '@/lib/webhooks/secret';
import { nextDueAfter } from './cadence';
import { claudeFireText, fireClaudeRoutine } from './claude-fire';
import { isAntworkStarted, TRIGGER_TOKEN_LABEL, type RoutineTriggerKind } from './trigger';
import { deliverRoutineDueEvents } from './mcp-events';
import { emitRoutineDueWebhook } from './routine-webhook';
import { logRoutineRunFailure } from './run-failure-log';
import type { RoutineDoc, RoutineRun } from './routines';

/**
 * Antwork as the clock: at each due time of a routine whose trigger is
 * Antwork's (`trigger.ts`), start the run in the user's AI.
 *
 *   schedule  → one Cloud Task per due time, at that exact time, named
 *               `rt-<routine>-<dueAt>-<gen>` so enqueueing twice is a no-op.
 *   claim     → a transaction records the run for that due time BEFORE
 *               anything goes out. Claude's fire API has no idempotency key,
 *               so a due time that once got a 200 is never fired again.
 *   fire      → Claude routine API, ChatGPT MCP events or a webhook.
 *   next      → the task for the next due time is queued.
 *
 * `gen` (the routine's `triggerGen`) moves on every pause, resume, edit of the
 * cadence or the trigger: a task queued under an older one does nothing, so
 * nothing has to be found and deleted.
 *
 * A run's outcome on the way: `firing` (claimed, being sent; retried while the
 * queue retries), then `fired` (sent; waiting for the AI to call
 * get_post_context), `ran` once it does, or `fire_failed` with a reason. The
 * hourly check (`markMissedRoutineRuns`) turns a `fired` run the AI never
 * picked up into `no_callback`, and a `firing` one the queue gave up on into
 * `fire_failed`.
 */

/** Cloud Tasks takes a schedule time up to 30 days ahead; past that the hourly check queues it later. */
const MAX_TASK_AHEAD_MS = 28 * 86_400_000;
/** While one attempt is sending, another for the same due time waits instead of sending again. */
const FIRING_LEASE_MS = 90_000;
/** After this long past its due time, a fire is given up rather than started hours late. */
export const FIRE_GIVE_UP_MS = 2 * 3600_000;

const ROUTINES = 'routines';

export interface FireTask {
  routineId: string;
  dueAt: number;
  gen: number;
}

export function fireTaskName(task: FireTask): string {
  return `rt-${task.routineId}-${task.dueAt}-${task.gen}`;
}

const tsMs = (v: unknown): number | null => {
  const t = v as { toMillis?: () => number } | undefined;
  return typeof t?.toMillis === 'function' ? t.toMillis() : null;
};

/**
 * Queue the task for the routine's next due time, if Antwork starts it. Safe
 * to call any number of times: the task name makes a repeat a no-op. Never
 * throws: the hourly check calls it again for every Antwork-started routine.
 */
export async function scheduleNextFire(routineId: string, doc: RoutineDoc, now: number = Date.now()): Promise<number | null> {
  if (doc.status !== 'active' || !isAntworkStarted(doc.trigger)) return null;
  const due = nextDueAfter(doc.cadence, tsMs(doc.createdAt) ?? now, now);
  if (due === null || due - now > MAX_TASK_AHEAD_MS) return null;
  const task: FireTask = { routineId, dueAt: due, gen: doc.triggerGen ?? 0 };
  try {
    await CloudTasksService.enqueueRoutineFire(task, fireTaskName(task), new Date(due));
    return due;
  } catch (error) {
    // error-reporting: log-only — the hourly check re-queues it; a due time it
    // cannot reach in time is recorded as a missed run, never lost silently.
    log.error('routine fire enqueue failed', {
      event: 'routine_fire_enqueue_failed',
      scope: 'routines.fire.enqueue',
      routineId,
      dueAt: due,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export type FireOutcome =
  | { outcome: 'stale' | 'already_fired' | 'not_found' }
  | { outcome: 'fired'; runId: string }
  | { outcome: 'fire_failed'; runId: string; reason: string }
  /** Send again on the queue's backoff. */
  | { outcome: 'retry'; reason: string };

type Claim =
  | { kind: 'skip'; outcome: 'stale' | 'already_fired' | 'not_found' }
  | { kind: 'wait' }
  | { kind: 'give_up'; doc: RoutineDoc; runId: string }
  | { kind: 'go'; doc: RoutineDoc; runId: string };

/** The claim, in one transaction: decides whether this attempt may send. Pure on its inputs, for tests. */
export function claimDecision(doc: RoutineDoc | null, task: FireTask, now: number): { decision: Claim['kind'] | 'skip'; skip?: 'stale' | 'already_fired' | 'not_found'; existing?: RoutineRun } {
  if (!doc) return { decision: 'skip', skip: 'not_found' };
  if (doc.status !== 'active' || !isAntworkStarted(doc.trigger) || (doc.triggerGen ?? 0) !== task.gen) {
    return { decision: 'skip', skip: 'stale' };
  }
  const existing = (doc.runs ?? []).find((r) => r.dueAt === task.dueAt);
  if (existing) {
    if (existing.outcome !== 'firing') return { decision: 'skip', skip: 'already_fired' };
    if ((existing.firingUntil ?? 0) > now) return { decision: 'wait' };
    return { decision: now - task.dueAt > FIRE_GIVE_UP_MS ? 'give_up' : 'go', existing };
  }
  return { decision: now - task.dueAt > FIRE_GIVE_UP_MS ? 'give_up' : 'go' };
}

async function claim(task: FireTask, now: number): Promise<Claim> {
  const ref = getAdminDb().collection(ROUTINES).doc(task.routineId);
  return getAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const doc = snap.exists ? (snap.data() as RoutineDoc) : null;
    const d = claimDecision(doc, task, now);
    if (d.decision === 'skip') return { kind: 'skip', outcome: d.skip! };
    if (d.decision === 'wait') return { kind: 'wait' };
    const runs = [...(doc!.runs ?? [])];
    let run = d.existing;
    if (!run) {
      run = {
        id: randomUUID(),
        dueAt: task.dueAt,
        startedAt: null,
        client: null,
        postIds: [],
        scheduled: 0,
        published: 0,
        outcome: 'firing',
        trigger: doc!.trigger?.kind ?? 'own_scheduler',
        firedAt: null,
        firingUntil: now + FIRING_LEASE_MS,
        fireAttempts: 1,
      };
      runs.push(run);
    } else {
      const i = runs.findIndex((r) => r.id === run!.id);
      runs[i] = { ...run, firingUntil: now + FIRING_LEASE_MS, fireAttempts: (run.fireAttempts ?? 1) + 1 };
    }
    tx.update(ref, { runs: runs.slice(-20) });
    return { kind: d.decision === 'give_up' ? 'give_up' : 'go', doc: doc!, runId: run.id };
  });
}

async function settleRun(routineId: string, runId: string, patch: Partial<RoutineRun>): Promise<void> {
  const ref = getAdminDb().collection(ROUTINES).doc(routineId);
  await getAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const runs = [...((snap.data() as RoutineDoc).runs ?? [])];
    const i = runs.findIndex((r) => r.id === runId);
    if (i < 0) return;
    // A run the AI already picked up stays `ran`, whatever this attempt learned late.
    if (runs[i].outcome === 'ran') return;
    runs[i] = { ...runs[i], ...patch };
    tx.update(ref, { runs });
  });
}

type Sent = { ok: true; sessionUrl?: string | null; delivered?: number } | { ok: false; retry: boolean; reason: string };

async function send(kind: RoutineTriggerKind, routineId: string, doc: RoutineDoc, dueAt: number): Promise<Sent> {
  if (kind === 'claude_routine') {
    const token = openSecret(TRIGGER_TOKEN_LABEL, doc.trigger?.tokenSealed);
    if (!token || !doc.trigger?.fireUrl) return { ok: false, retry: false, reason: 'token_unreadable' };
    const r = await fireClaudeRoutine({ fireUrl: doc.trigger.fireUrl, token, text: claudeFireText({ id: routineId, name: doc.name, dueAt, timezone: doc.cadence?.timezone }) });
    return r.ok ? { ok: true, sessionUrl: r.sessionUrl } : { ok: false, retry: r.retry, reason: r.reason };
  }
  if (kind === 'chatgpt_events') {
    const r = await deliverRoutineDueEvents({ routineId, doc, dueAt });
    if (r.delivered > 0) return { ok: true, delivered: r.delivered };
    if (r.subscriptions === 0) return { ok: false, retry: false, reason: 'no_subscriptions' };
    return { ok: false, retry: r.retryable, reason: 'delivery_failed' };
  }
  const r = await emitRoutineDueWebhook({ routineId, doc, dueAt });
  // `enqueue_failed` is ours and transient: retried; the rest need the user.
  return r.queued > 0 ? { ok: true, delivered: r.queued } : { ok: false, retry: r.reason === 'enqueue_failed', reason: r.reason };
}

/** The Cloud Task's work for one due time. */
export async function fireRoutineDue(task: FireTask, now: number = Date.now()): Promise<FireOutcome> {
  const c = await claim(task, now);
  if (c.kind === 'skip') return { outcome: c.outcome };
  if (c.kind === 'wait') return { outcome: 'retry', reason: 'in_flight' };

  const kind = c.doc.trigger!.kind;
  const props = { routine_id: task.routineId, workspace_id: c.doc.workspaceId, trigger: kind, due_at: new Date(task.dueAt).toISOString() };

  if (c.kind === 'give_up') {
    await settleRun(task.routineId, c.runId, { outcome: 'fire_failed', fireError: 'expired', firingUntil: null });
    await captureServer(c.doc.ownerId, EVENTS.ROUTINE_FIRE_FAILED, { ...props, ...routineAlertProps(c.doc, task.dueAt, 'expired') });
    await logRoutineRunFailure({ routineId: task.routineId, doc: c.doc, outcome: 'fire_failed', reason: 'expired', dueAt: task.dueAt });
    await scheduleNextFire(task.routineId, c.doc, now);
    return { outcome: 'fire_failed', runId: c.runId, reason: 'expired' };
  }

  const sent = await send(kind, task.routineId, c.doc, task.dueAt);
  if (sent.ok) {
    await settleRun(task.routineId, c.runId, {
      outcome: 'fired',
      firedAt: now,
      firingUntil: null,
      sessionUrl: sent.sessionUrl ?? null,
      fireError: null,
    });
    await captureServer(c.doc.ownerId, EVENTS.ROUTINE_FIRED, { ...props, outcome: 'fired', delivered: sent.delivered ?? 1 });
    await scheduleNextFire(task.routineId, c.doc, now);
    return { outcome: 'fired', runId: c.runId };
  }
  if (sent.retry) {
    // Lease released so the queue's next attempt sends again; the run stays `firing`.
    await settleRun(task.routineId, c.runId, { firingUntil: null, fireError: sent.reason });
    return { outcome: 'retry', reason: sent.reason };
  }
  await settleRun(task.routineId, c.runId, { outcome: 'fire_failed', firingUntil: null, fireError: sent.reason });
  await captureServer(c.doc.ownerId, EVENTS.ROUTINE_FIRE_FAILED, { ...props, ...routineAlertProps(c.doc, task.dueAt, sent.reason) });
  await logRoutineRunFailure({ routineId: task.routineId, doc: c.doc, outcome: 'fire_failed', reason: sent.reason, dueAt: task.dueAt });
  await scheduleNextFire(task.routineId, c.doc, now);
  return { outcome: 'fire_failed', runId: c.runId, reason: sent.reason };
}

/** Bump `triggerGen` so tasks queued for the old schedule do nothing. */
export function nextTriggerGen(doc: Pick<RoutineDoc, 'triggerGen'>): number {
  return (doc.triggerGen ?? 0) + 1;
}
