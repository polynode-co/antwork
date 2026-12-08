import { randomUUID } from 'crypto';
import { routineAlertProps } from './alert-props';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { canInWorkspace, isWorkspaceMember, workspaceBillingOwner } from '@/lib/workspace-access';
import { ownerHasWebhooks, ownerRoutineLimit } from '@/lib/billing/analytics-access';
import { billingUrl } from '@/lib/billing/limit-reply';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import {
  lastDueAtOrBefore,
  nextDueAfter,
  validateRoutineFields,
  type RoutineCadence,
  type RoutineFields,
  type RoutineMode,
} from './cadence';
import { isAntworkStarted, publicTrigger, validateTrigger, type PublicRoutineTrigger, type RoutineTriggerKind, type StoredRoutineTrigger } from './trigger';
import { FIRE_GIVE_UP_MS, fireRoutineDue, nextTriggerGen, scheduleNextFire } from './fire';
import { logRoutineRunFailure } from './run-failure-log';
import { checkRoutineListening } from './listen-check';
import { sendRoutineMissDigests } from './miss-digest';

/**
 * Routines: a cadence and a brief the user's own AI follows on its own
 * schedule (Claude's scheduled tasks, ChatGPT's, Codex automations). Antwork
 * never writes the posts. It keeps the plan, hands it to the AI at each run
 * (`get_post_context(routine_id=…)`), holds the run to the routine's mode and
 * post limit, records what each run made, and notices a run that never came.
 *
 * Why: a recurring job run from a scheduler on the user's side leaves nothing
 * in Antwork knowing what was meant to happen or whether it did.
 *
 * One engine behind the web app's Routines page and the internal routes the
 * agent service calls. Refusals are snake_case codes each surface words.
 */

export const ROUTINES_COLLECTION = 'routines';
/** A run started up to this long before its due time counts for that time. */
export const RUN_EARLY_MS = 2 * 3600_000;
/** ...and up to this long after. Past it, the due time is a missed run. */
export const RUN_GRACE_MS = 6 * 3600_000;
/** Posts made within this long of a run's start belong to that run. */
export const RUN_OPEN_MS = 3 * 3600_000;
/** Runs kept on the routine, newest last. */
export const MAX_RUNS_KEPT = 20;

export type RoutineStatus = 'active' | 'paused';

/**
 * `ran`: the AI started it. `missed`: an own-scheduler due time nobody ran.
 * When Antwork starts runs (`fire.ts`): `firing` (claimed, being sent),
 * `fired` (sent, the AI has not called back yet), `fire_failed` (Antwork could
 * not start it, see `fireError`), `no_callback` (sent, but the AI never picked
 * it up).
 */
export type RoutineRunOutcome = 'ran' | 'missed' | 'firing' | 'fired' | 'fire_failed' | 'no_callback';

/** How long a `fired` run waits for the AI's get_post_context before it is `no_callback`. */
export const CALLBACK_WINDOW_MS = RUN_OPEN_MS;

export interface RoutineRun {
  id: string;
  /** The due time it ran for (ms), or null for a run outside the cadence. */
  dueAt: number | null;
  /** When the AI started it (ms); null until it does. */
  startedAt: number | null;
  client: string | null;
  postIds: string[];
  scheduled: number;
  published: number;
  outcome: RoutineRunOutcome;
  /** What started it, when Antwork did. */
  trigger?: RoutineTriggerKind;
  /** When Antwork's start went out (ms). */
  firedAt?: number | null;
  /** While an attempt is sending, other attempts wait until this time (ms). */
  firingUntil?: number | null;
  fireAttempts?: number;
  /** Why Antwork could not start it (`token_invalid`, `no_subscriptions`, …). */
  fireError?: string | null;
  /** The Claude Code session the run opened, to watch it. */
  sessionUrl?: string | null;
  /** When the daily missed-run digest listed this run (ms), so the next one does not (`miss-digest.ts`). */
  digestedAt?: number | null;
}

export interface RoutineDoc extends RoutineFields {
  workspaceId: string;
  ownerId: string;
  createdBy: string;
  status: RoutineStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  lastRunAt: Timestamp | null;
  runs: RoutineRun[];
  /** The latest due time the missed-run check has settled. */
  lastCheckedDueAt?: number | null;
  /** What starts each run; absent means the user's AI on its own schedule. */
  trigger?: StoredRoutineTrigger;
  /** Moves on every change to when or how Antwork starts it (`fire.ts`). */
  triggerGen?: number;
  /** Why Antwork paused it itself: `plan` when the owner's plan keeps fewer routines. */
  statusReason?: 'plan' | null;
  /**
   * Set ahead of a run by the hourly check when ChatGPT is not subscribed to
   * this routine (`listen-check.ts`), cleared when it subscribes again or a
   * later check finds it listening. `dueAt` is the run it was found for (ms).
   */
  listenWarning?: { dueAt: number; at: number } | null;
}

export type RoutineRefusalCode =
  | 'routine_not_found'
  | 'workspace_not_found'
  | 'role_forbidden'
  | 'invalid_routine'
  | 'routine_account_not_in_workspace'
  | 'routine_limit_reached'
  | 'routine_paused'
  | 'routine_account_outside'
  | 'routine_drafts_only'
  | 'routine_no_publish'
  | 'routine_run_full'
  | 'trigger_unavailable'
  | 'trigger_requires_upgrade';

export interface RoutineRefusal {
  ok: false;
  code: RoutineRefusalCode;
  message: string;
  param?: string;
  upgradeUrl?: string;
}

export interface PublicRoutineRun {
  id: string;
  dueAt: string | null;
  startedAt: string | null;
  client: string | null;
  postIds: string[];
  posts: number;
  scheduled: number;
  published: number;
  outcome: RoutineRunOutcome;
  trigger: RoutineTriggerKind | null;
  firedAt: string | null;
  fireError: string | null;
  sessionUrl: string | null;
}

export interface PublicRoutine {
  object: 'routine';
  id: string;
  workspaceId: string;
  name: string;
  brief: string;
  accountIds: string[];
  cadence: RoutineCadence;
  mode: RoutineMode;
  maxPostsPerRun: number;
  status: RoutineStatus;
  /** `plan`: Antwork paused it because the owner's plan keeps fewer routines. */
  statusReason: 'plan' | null;
  trigger: PublicRoutineTrigger;
  createdAt: string | null;
  lastRunAt: string | null;
  nextDueAt: string | null;
  /** The latest run, or null before the first. */
  lastRun: PublicRoutineRun | null;
  /**
   * Something that will make the next run fail unless the user acts first.
   * `chatgpt_not_listening`: ChatGPT is not subscribed to this routine, so
   * the run due at `dueAt` will not start until the user asks ChatGPT again.
   */
  warning: { kind: 'chatgpt_not_listening'; dueAt: string } | null;
  /** Runs that did not happen among the kept ones: missed, failed to start, or never picked up. */
  missedRuns: number;
  /** Kept runs, newest first. */
  runs: PublicRoutineRun[];
}

const refuse = (code: RoutineRefusalCode, message: string, extra: Partial<RoutineRefusal> = {}): RoutineRefusal => ({
  ok: false,
  code,
  message,
  ...extra,
});

const iso = (ms: number | null | undefined): string | null => (typeof ms === 'number' ? new Date(ms).toISOString() : null);
const tsMs = (v: unknown): number | null => {
  const t = v as { toMillis?: () => number } | undefined;
  return typeof t?.toMillis === 'function' ? t.toMillis() : null;
};

function serializeRun(r: RoutineRun): PublicRoutineRun {
  return {
    id: r.id,
    dueAt: iso(r.dueAt),
    startedAt: iso(r.startedAt),
    client: r.client ?? null,
    postIds: r.postIds ?? [],
    posts: (r.postIds ?? []).length,
    scheduled: r.scheduled ?? 0,
    published: r.published ?? 0,
    outcome: r.outcome,
    trigger: r.trigger ?? null,
    firedAt: iso(r.firedAt),
    fireError: r.fireError ?? null,
    sessionUrl: r.sessionUrl ?? null,
  };
}

const DID_NOT_HAPPEN = new Set<RoutineRunOutcome>(['missed', 'fire_failed', 'no_callback']);

export function serializeRoutine(id: string, d: RoutineDoc, now: number = Date.now()): PublicRoutine {
  const runs = [...(d.runs ?? [])];
  const anchor = tsMs(d.createdAt) ?? now;
  return {
    object: 'routine',
    id,
    workspaceId: d.workspaceId,
    name: d.name,
    brief: d.brief,
    accountIds: d.accountIds ?? [],
    cadence: d.cadence,
    mode: d.mode,
    maxPostsPerRun: d.maxPostsPerRun,
    status: d.status,
    statusReason: d.status === 'paused' ? d.statusReason ?? null : null,
    trigger: publicTrigger(d.trigger),
    createdAt: iso(tsMs(d.createdAt)),
    lastRunAt: iso(tsMs(d.lastRunAt)),
    nextDueAt: d.status === 'active' ? iso(nextDueAfter(d.cadence, anchor, now)) : null,
    lastRun: runs.length ? serializeRun(runs[runs.length - 1]) : null,
    warning:
      d.status === 'active' && d.trigger?.kind === 'chatgpt_events' && d.listenWarning
        ? {
            kind: 'chatgpt_not_listening',
            // Nothing cleared it since the run it was found for: the next one is the one at risk.
            dueAt: new Date(d.listenWarning.dueAt > now ? d.listenWarning.dueAt : nextDueAfter(d.cadence, anchor, now) ?? d.listenWarning.dueAt).toISOString(),
          }
        : null,
    missedRuns: runs.filter((r) => DID_NOT_HAPPEN.has(r.outcome)).length,
    runs: runs.reverse().map(serializeRun),
  };
}

/** The due time a run starting at `now` is for: the nearest one it is early or late for, if any. */
export function dueAtForRun(cadence: RoutineCadence, anchorMs: number, now: number): number | null {
  const due = lastDueAtOrBefore(cadence, anchorMs, now + RUN_EARLY_MS);
  return due !== null && due >= now - RUN_GRACE_MS ? due : null;
}

/**
 * The run still open at `now`, if any: one the AI started within
 * `RUN_OPEN_MS`, or one Antwork started (or is starting) within the callback
 * window, which the AI's first call joins instead of opening a second run.
 */
export function openRun(runs: RoutineRun[], now: number): RoutineRun | null {
  for (let i = runs.length - 1; i >= 0; i--) {
    const r = runs[i];
    if (r.outcome === 'ran' && r.startedAt !== null && now - r.startedAt <= RUN_OPEN_MS) return r;
    if ((r.outcome === 'fired' || r.outcome === 'firing') && r.dueAt !== null) {
      const sentAt = r.firedAt ?? r.dueAt;
      if (now >= r.dueAt - RUN_EARLY_MS && now - sentAt <= CALLBACK_WINDOW_MS) return r;
    }
  }
  return null;
}

/** An Antwork-started run the AI just picked up becomes an ordinary run. */
function joined(run: RoutineRun, now: number, client: string | null | undefined): RoutineRun {
  if (run.outcome === 'ran') return run;
  return { ...run, outcome: 'ran', startedAt: now, client: client ?? run.client ?? null, firingUntil: null };
}

/**
 * Whether a due time went without a run: none started for it, or in its
 * window. Pure, for the cron and its tests.
 */
export function ranFor(runs: RoutineRun[], dueAt: number): boolean {
  return runs.some(
    (r) =>
      r.dueAt === dueAt ||
      (r.outcome === 'ran' && r.startedAt !== null && r.startedAt >= dueAt - RUN_EARLY_MS && r.startedAt <= dueAt + RUN_GRACE_MS),
  );
}

const keep = (runs: RoutineRun[]) => runs.slice(-MAX_RUNS_KEPT);

// ── Managing routines (web app) ─────────────────────────────────────────────

async function workspaceGate(userId: string, workspaceId: string, write: boolean): Promise<RoutineRefusal | null> {
  if (!(await isWorkspaceMember(userId, workspaceId))) {
    return refuse('workspace_not_found', `No workspace \`${workspaceId}\` on this account.`, { param: 'workspaceId' });
  }
  if (write && !(await canInWorkspace(userId, workspaceId, 'send_post'))) {
    return refuse('role_forbidden', 'Your role in this workspace cannot send posts, so it cannot set up routines.');
  }
  return null;
}

/** The accounts must be this workspace's. */
async function accountsGate(workspaceId: string, accountIds: string[]): Promise<RoutineRefusal | null> {
  const db = getAdminDb();
  const snaps = await db.getAll(...accountIds.map((id) => db.collection('social_accounts').doc(id)));
  const foreign = snaps.find((s) => !s.exists || s.get('workspaceId') !== workspaceId);
  return foreign
    ? refuse('routine_account_not_in_workspace', `Account \`${foreign.id}\` is not connected to this workspace.`, { param: 'accountIds' })
    : null;
}

async function loadRoutine(routineId: string) {
  if (!routineId || routineId.includes('/')) return null;
  const ref = getAdminDb().collection(ROUTINES_COLLECTION).doc(routineId);
  const snap = await ref.get();
  return snap.exists ? { ref, doc: snap.data() as RoutineDoc } : null;
}

/** A webhook-started routine needs the webhooks entitlement (paid plans). */
async function webhookTriggerGate(
  trigger: StoredRoutineTrigger,
  ownerId: string | undefined,
  workspaceId: string
): Promise<RoutineRefusal | null> {
  if (trigger.kind !== 'webhook' || (await ownerHasWebhooks(ownerId))) return null;
  return refuse(
    'trigger_requires_upgrade',
    `Starting a routine with a webhook needs webhooks, part of every paid plan: ${billingUrl('webhooks', { plan: 'builder', reason: 'webhooks', workspaceId })}`,
    { param: 'trigger.kind', upgradeUrl: billingUrl('webhooks', { plan: 'builder', reason: 'webhooks', workspaceId }) },
  );
}

const notFound = (routineId: string) => refuse('routine_not_found', `No routine \`${routineId}\` in this workspace.`);

/**
 * A routine asked for in a workspace it is not in. When it is in another of
 * the actor's workspaces the refusal names that one, so the AI's next call
 * goes there instead of looking for it (#3033). Anyone else's routine stays
 * "not found".
 */
async function inAnotherWorkspace(actorId: string, routineId: string, workspaceId: string): Promise<RoutineRefusal> {
  if (!(await isWorkspaceMember(actorId, workspaceId))) return notFound(routineId);
  const snap = await getAdminDb().collection('workspaces').doc(workspaceId).get();
  const name = snap.get('name');
  const where = typeof name === 'string' && name ? `the workspace "${name}"` : 'another of your workspaces';
  return refuse(
    'routine_not_found',
    `Routine \`${routineId}\` is in ${where}, not this one. Pass workspace_id="${workspaceId}" on every call for it.`,
  );
}

export async function listRoutines(userId: string, workspaceId: string) {
  const gate = await workspaceGate(userId, workspaceId, false);
  if (gate) return gate;
  const snap = await getAdminDb().collection(ROUTINES_COLLECTION).where('workspaceId', '==', workspaceId).get();
  const now = Date.now();
  const routines = snap.docs
    .map((d) => serializeRoutine(d.id, d.data() as RoutineDoc, now))
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  return { ok: true as const, routines };
}

/**
 * Pause an owner's routines beyond what their plan keeps (Free: 1), oldest
 * kept. Run by the hourly cron and before a run opens, so a downgrade takes
 * effect within the hour. Never resumes anything: the user does, and resuming
 * checks the limit again. Returns the ids it paused.
 */
export async function enforceRoutineLimit(ownerId: string, now: number = Date.now()): Promise<string[]> {
  const limit = await ownerRoutineLimit(ownerId);
  if (limit === null) return [];
  const snap = await getAdminDb()
    .collection(ROUTINES_COLLECTION)
    .where('ownerId', '==', ownerId)
    .where('status', '==', 'active')
    .get();
  if (snap.size <= limit) return [];
  const extra = pickOverLimit(
    snap.docs.map((d) => ({ id: d.id, createdAt: tsMs((d.data() as RoutineDoc).createdAt) ?? now })),
    limit,
  );
  for (const id of extra) {
    const doc = snap.docs.find((d) => d.id === id)!;
    await doc.ref.update({
      status: 'paused',
      statusReason: 'plan',
      triggerGen: nextTriggerGen(doc.data() as RoutineDoc),
      updatedAt: Timestamp.fromMillis(now),
    });
  }
  return extra;
}

/** Pure: the routines past `limit`, keeping the oldest. */
export function pickOverLimit(routines: Array<{ id: string; createdAt: number }>, limit: number): string[] {
  return [...routines].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)).slice(limit).map((r) => r.id);
}

export async function createRoutine(userId: string, workspaceId: string, input: Record<string, unknown>) {
  const gate = await workspaceGate(userId, workspaceId, true);
  if (gate) return gate;
  const checked = validateRoutineFields(input);
  if (!checked.ok) return refuse(checked.code, checked.message, { param: checked.param });
  const fields = checked.fields as RoutineFields;
  const accounts = await accountsGate(workspaceId, fields.accountIds);
  if (accounts) return accounts;

  const trigger = validateTrigger(input.trigger, null);
  if (!trigger.ok) return refuse(trigger.code, trigger.message, { param: trigger.param });

  const db = getAdminDb();
  const ownerId = await workspaceBillingOwner(workspaceId, userId);
  const triggerGate = await webhookTriggerGate(trigger.trigger, ownerId, workspaceId);
  if (triggerGate) return triggerGate;
  const limit = await ownerRoutineLimit(ownerId);
  if (limit !== null) {
    const owned = await db.collection(ROUTINES_COLLECTION).where('ownerId', '==', ownerId).get();
    if (owned.size >= limit) {
      return refuse(
        'routine_limit_reached',
        `The Free plan keeps ${limit} routine. Every paid plan keeps as many as you like: ${billingUrl('routines', { plan: 'builder', reason: 'routines', workspaceId })}`,
        { upgradeUrl: billingUrl('routines', { plan: 'builder', reason: 'routines', workspaceId }) },
      );
    }
  }

  const now = Timestamp.now();
  const doc: RoutineDoc = {
    ...fields,
    workspaceId,
    ownerId,
    createdBy: userId,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    lastRunAt: null,
    runs: [],
    lastCheckedDueAt: null,
    trigger: trigger.trigger,
    triggerGen: 0,
  };
  const ref = db.collection(ROUTINES_COLLECTION).doc();
  await ref.set(doc);
  await scheduleNextFire(ref.id, doc);
  await captureServer(userId, EVENTS.ROUTINE_CREATED, {
    routine_id: ref.id,
    workspace_id: workspaceId,
    mode: fields.mode,
    cadence_kind: fields.cadence.kind,
    trigger: trigger.trigger.kind,
    accounts: fields.accountIds.length,
    max_posts_per_run: fields.maxPostsPerRun,
  });
  return { ok: true as const, routine: serializeRoutine(ref.id, doc) };
}

export async function updateRoutine(userId: string, workspaceId: string, routineId: string, input: Record<string, unknown>) {
  const gate = await workspaceGate(userId, workspaceId, true);
  if (gate) return gate;
  const loaded = await loadRoutine(routineId);
  if (!loaded || loaded.doc.workspaceId !== workspaceId) return notFound(routineId);
  const checked = validateRoutineFields(input, true);
  if (!checked.ok) return refuse(checked.code, checked.message, { param: checked.param });
  const patch: Partial<RoutineDoc> = { ...checked.fields };
  if (patch.accountIds) {
    const accounts = await accountsGate(workspaceId, patch.accountIds);
    if (accounts) return accounts;
  }
  if (input.status !== undefined) {
    if (input.status !== 'active' && input.status !== 'paused') {
      return refuse('invalid_routine', '`status` must be `active` or `paused`.', { param: 'status' });
    }
    if (input.status === 'active' && loaded.doc.status !== 'active') {
      const limit = await ownerRoutineLimit(loaded.doc.ownerId);
      if (limit !== null) {
        const active = await getAdminDb()
          .collection(ROUTINES_COLLECTION)
          .where('ownerId', '==', loaded.doc.ownerId)
          .where('status', '==', 'active')
          .get();
        if (active.size >= limit) {
          return refuse(
            'routine_limit_reached',
            `The Free plan keeps ${limit} active routine. Pause another one first, or upgrade to keep as many as you like: ${billingUrl('routines', { plan: 'builder', reason: 'routines', workspaceId })}`,
            { upgradeUrl: billingUrl('routines', { plan: 'builder', reason: 'routines', workspaceId }) },
          );
        }
      }
    }
    patch.status = input.status;
    patch.statusReason = null;
    // A resumed routine is not blamed for the runs it skipped while paused.
    if (input.status === 'active') patch.lastCheckedDueAt = Date.now();
  }
  if (patch.cadence) patch.lastCheckedDueAt = Date.now();
  if (input.trigger !== undefined) {
    const trigger = validateTrigger(input.trigger, loaded.doc.trigger);
    if (!trigger.ok) return refuse(trigger.code, trigger.message, { param: trigger.param });
    const triggerGate = await webhookTriggerGate(trigger.trigger, loaded.doc.ownerId, workspaceId);
    if (triggerGate) return triggerGate;
    patch.trigger = trigger.trigger;
    // A notice about the old trigger says nothing about the new one; the next check decides again.
    if (loaded.doc.listenWarning && trigger.trigger.kind !== loaded.doc.trigger?.kind) patch.listenWarning = null;
  }
  // Any change to when or how Antwork starts it retires the tasks already queued.
  if (patch.cadence || patch.status || patch.trigger) patch.triggerGen = nextTriggerGen(loaded.doc);
  const next = { ...patch, updatedAt: Timestamp.now() };
  await loaded.ref.update(next);
  const merged = { ...loaded.doc, ...next } as RoutineDoc;
  if (patch.triggerGen !== undefined) await scheduleNextFire(routineId, merged);
  return { ok: true as const, routine: serializeRoutine(routineId, merged) };
}

export async function deleteRoutine(userId: string, workspaceId: string, routineId: string) {
  const gate = await workspaceGate(userId, workspaceId, true);
  if (gate) return gate;
  const loaded = await loadRoutine(routineId);
  if (!loaded || loaded.doc.workspaceId !== workspaceId) return notFound(routineId);
  await loaded.ref.delete();
  return { ok: true as const };
}

/**
 * "Run it now" on the Routines page, for a routine Antwork starts: one fire
 * through the same claim as a due time (`fireRoutineDue`), keyed on the
 * current minute, so a double click or a retried request starts it once.
 * A routine the user's AI runs on its own schedule cannot be started from
 * here; the page offers its prompt instead.
 */
export async function runRoutineNow(userId: string, workspaceId: string, routineId: string, now: number = Date.now()) {
  const gate = await workspaceGate(userId, workspaceId, true);
  if (gate) return gate;
  const loaded = await loadRoutine(routineId);
  if (!loaded || loaded.doc.workspaceId !== workspaceId) return notFound(routineId);
  if (loaded.doc.status !== 'active') return refuse('routine_paused', 'Resume the routine to run it.');
  if (!isAntworkStarted(loaded.doc.trigger)) {
    return refuse('trigger_unavailable', "This routine runs on your AI's own schedule: paste its prompt into your AI to run it now.");
  }
  const dueAt = Math.floor(now / 60_000) * 60_000;
  const result = await fireRoutineDue({ routineId, dueAt, gen: loaded.doc.triggerGen ?? 0 }, now);
  const fresh = await loadRoutine(routineId);
  return {
    ok: true as const,
    outcome: result.outcome,
    reason: 'reason' in result ? result.reason : null,
    routine: fresh ? serializeRoutine(routineId, fresh.doc, now) : null,
  };
}

// ── A run, from the user's AI (agent service → internal routes) ─────────────

export interface QueuedPost {
  postId: string;
  accountId: string;
  platform: string | null;
  scheduledFor: string | null;
  text: string;
}

export interface RoutineRunContext {
  routine: Pick<PublicRoutine, 'id' | 'name' | 'brief' | 'accountIds' | 'cadence' | 'mode' | 'maxPostsPerRun' | 'nextDueAt'>;
  run: { id: string; dueAt: string | null; postsSoFar: number; remaining: number };
  lastRun: PublicRoutineRun | null;
  /** Posts already scheduled on the routine's accounts until its next due time: don't repeat them. */
  queued: QueuedPost[];
  instructions: string;
}

const MODE_INSTRUCTIONS: Record<RoutineMode, string> = {
  draft:
    'Write the posts the brief asks for, no more than `run.remaining`, with create_post(..., routine_id). Leave them as drafts: the user approves them in Antwork. Do not schedule or publish them.',
  schedule:
    'Write the posts the brief asks for, no more than `run.remaining`, with create_post(..., routine_id), then schedule them with schedule_post(..., routine_id), at the times the brief names or scheduled_for="next_slot". Do not publish now.',
  publish:
    'Write the posts the brief asks for, no more than `run.remaining`, with create_post(..., routine_id), then schedule or publish them with schedule_post / publish_post (routine_id). The owner allowed this routine to post without asking.',
};

const COMMON_INSTRUCTIONS =
  " Use only the routine's `accountIds`, read each account's voice with get_post_context(account_ids=...), and skip topics already in `queued`. Without a file to attach, skip a platform that needs media rather than draft a post that cannot go out.";

async function queuedPosts(workspaceId: string, accountIds: string[], until: number | null): Promise<QueuedPost[]> {
  const now = new Date();
  const horizon = new Date(until ?? now.getTime() + 7 * 86_400_000);
  const snap = await getAdminDb()
    .collection('posts')
    .where('workspaceId', '==', workspaceId)
    .where('status', '==', 'scheduled')
    .where('scheduledFor', '>=', Timestamp.fromDate(now))
    .where('scheduledFor', '<=', Timestamp.fromDate(horizon))
    .orderBy('scheduledFor', 'asc')
    .limit(60)
    .get();
  const wanted = new Set(accountIds);
  return snap.docs
    .map((d) => ({ id: d.id, data: d.data() }))
    .filter(({ data }) => wanted.has(String(data.accountId ?? '')))
    .slice(0, 20)
    .map(({ id, data }) => {
      const content = (data.content ?? {}) as { text?: string };
      return {
        postId: id,
        accountId: String(data.accountId),
        platform: (data.platform as string | undefined) ?? null,
        scheduledFor: iso(tsMs(data.scheduledFor)),
        text: String(content.text ?? data.text ?? '').slice(0, 160),
      };
    });
}

/**
 * Open (or join) this routine's run for `get_post_context(routine_id=…)`, and
 * hand the AI everything it needs to follow it. A second call within
 * `RUN_OPEN_MS` joins the same run, so a retry is not a second run.
 */
export async function openRoutineRun(input: {
  routineId: string;
  workspaceId: string;
  actorId: string;
  client?: string | null;
  now?: number;
}): Promise<{ ok: true; context: RoutineRunContext } | RoutineRefusal> {
  const now = input.now ?? Date.now();
  if (!(await isWorkspaceMember(input.actorId, input.workspaceId))) return notFound(input.routineId);
  const loaded = await loadRoutine(input.routineId);
  if (!loaded) return notFound(input.routineId);
  if (loaded.doc.workspaceId !== input.workspaceId) return inAnotherWorkspace(input.actorId, input.routineId, loaded.doc.workspaceId);
  if (loaded.doc.status === 'active' && (await enforceRoutineLimit(loaded.doc.ownerId, now)).includes(input.routineId)) {
    loaded.doc.status = 'paused';
    loaded.doc.statusReason = 'plan';
  }
  if (loaded.doc.status !== 'active') {
    const why =
      loaded.doc.statusReason === 'plan'
        ? `Routine "${loaded.doc.name}" was paused when the user's plan kept fewer routines. Every plan keeps any number now: the user can resume it on the Autopilot page.`
        : `Routine "${loaded.doc.name}" is paused in Antwork, so this run does nothing. The user can resume it on the Routines page.`;
    return refuse('routine_paused', why, loaded.doc.statusReason === 'plan' ? { upgradeUrl: billingUrl('routines', { plan: 'builder', reason: 'routines', workspaceId: input.workspaceId }) } : {});
  }

  const db = getAdminDb();
  const { doc, run, started } = await db.runTransaction(async (tx) => {
    const snap = await tx.get(loaded.ref);
    const d = snap.data() as RoutineDoc;
    const runs = [...(d.runs ?? [])];
    let current = openRun(runs, now);
    let isNew = false;
    if (current && current.outcome !== 'ran') {
      const picked = joined(current, now, input.client);
      runs[runs.findIndex((x) => x.id === current!.id)] = picked;
      current = picked;
      isNew = true;
      tx.update(loaded.ref, { runs: keep(runs), lastRunAt: Timestamp.fromMillis(now) });
    } else if (!current) {
      current = {
        id: randomUUID(),
        dueAt: dueAtForRun(d.cadence, tsMs(d.createdAt) ?? now, now),
        startedAt: now,
        client: input.client ?? null,
        postIds: [],
        scheduled: 0,
        published: 0,
        outcome: 'ran',
      };
      runs.push(current);
      isNew = true;
      tx.update(loaded.ref, { runs: keep(runs), lastRunAt: Timestamp.fromMillis(now) });
    }
    return { doc: d, run: current, started: isNew };
  });

  if (started) {
    await captureServer(loaded.doc.ownerId, EVENTS.ROUTINE_RUN_RECORDED, {
      routine_id: input.routineId,
      workspace_id: input.workspaceId,
      phase: 'started',
      client: input.client ?? null,
      on_schedule: run.dueAt !== null,
      posts: 0,
    });
  }

  const nextDue = nextDueAfter(doc.cadence, tsMs(doc.createdAt) ?? now, now);
  const earlier = (doc.runs ?? []).filter((r) => r.id !== run.id);
  const previous = earlier.length ? earlier[earlier.length - 1] : null;
  return {
    ok: true,
    context: {
      routine: {
        id: input.routineId,
        name: doc.name,
        brief: doc.brief,
        accountIds: doc.accountIds,
        cadence: doc.cadence,
        mode: doc.mode,
        maxPostsPerRun: doc.maxPostsPerRun,
        nextDueAt: iso(nextDue),
      },
      run: {
        id: run.id,
        dueAt: iso(run.dueAt),
        postsSoFar: run.postIds.length,
        remaining: Math.max(0, doc.maxPostsPerRun - run.postIds.length),
      },
      lastRun: previous ? serializeRun(previous) : null,
      queued: await queuedPosts(input.workspaceId, doc.accountIds, nextDue),
      instructions: MODE_INSTRUCTIONS[doc.mode] + COMMON_INSTRUCTIONS,
    },
  };
}

export type RoutineAction = 'draft' | 'schedule' | 'publish';

/**
 * May this action happen under the routine? The routine's accounts, its mode
 * and, for new drafts, the room left in the open run. Checked before anything
 * is written; `recordRoutinePosts` records it after.
 */
export async function routineGate(input: {
  routineId: string;
  workspaceId: string;
  action: RoutineAction;
  accountIds: string[];
  newPosts?: number;
  now?: number;
}): Promise<{ ok: true; routine: RoutineDoc } | RoutineRefusal> {
  const loaded = await loadRoutine(input.routineId);
  if (!loaded || loaded.doc.workspaceId !== input.workspaceId) return notFound(input.routineId);
  const r = loaded.doc;
  if (r.status !== 'active') {
    return refuse('routine_paused', `Routine "${r.name}" is paused in Antwork. Nothing was written.`);
  }
  const outside = input.accountIds.find((id) => !r.accountIds.includes(id));
  if (outside) {
    return refuse(
      'routine_account_outside',
      `Account \`${outside}\` is not one of routine "${r.name}"'s accounts (${r.accountIds.join(', ')}). Nothing was written.`,
    );
  }
  if (input.action === 'schedule' && r.mode === 'draft') {
    return refuse(
      'routine_drafts_only',
      `Routine "${r.name}" leaves drafts for the user to approve; it does not schedule. The drafts are saved; the user schedules them in Antwork.`,
    );
  }
  if (input.action === 'publish' && r.mode !== 'publish') {
    return refuse(
      'routine_no_publish',
      r.mode === 'schedule'
        ? `Routine "${r.name}" schedules but does not publish now: use schedule_post with routine_id instead.`
        : `Routine "${r.name}" leaves drafts for the user to approve; it does not publish.`,
    );
  }
  if (input.action === 'draft') {
    const now = input.now ?? Date.now();
    const current = openRun(r.runs ?? [], now);
    const made = current?.postIds.length ?? 0;
    if (made + (input.newPosts ?? 1) > r.maxPostsPerRun) {
      return refuse(
        'routine_run_full',
        `Routine "${r.name}" makes at most ${r.maxPostsPerRun} posts a run, and this run has made ${made}. Nothing was written. Stop here, or tell the user the brief asks for more than the routine allows.`,
      );
    }
  }
  return { ok: true, routine: r };
}

/**
 * Record posts a routine action produced on its open run (opening one when
 * the AI skipped get_post_context). New drafts are also tagged with
 * `routineId`, so the web app can show where a post came from.
 */
export async function recordRoutinePosts(input: {
  routineId: string;
  kind: 'drafted' | 'scheduled' | 'published';
  postIds: string[];
  client?: string | null;
  now?: number;
}): Promise<void> {
  if (!input.postIds.length) return;
  const now = input.now ?? Date.now();
  const loaded = await loadRoutine(input.routineId);
  if (!loaded) return;
  const db = getAdminDb();
  const { run, ownerId } = await db.runTransaction(async (tx) => {
    const snap = await tx.get(loaded.ref);
    const d = snap.data() as RoutineDoc;
    const runs = [...(d.runs ?? [])];
    let current = openRun(runs, now);
    if (current && current.outcome !== 'ran') {
      const picked = joined(current, now, input.client);
      runs[runs.findIndex((x) => x.id === current!.id)] = picked;
      current = picked;
    } else if (!current) {
      current = {
        id: randomUUID(),
        dueAt: dueAtForRun(d.cadence, tsMs(d.createdAt) ?? now, now),
        startedAt: now,
        client: input.client ?? null,
        postIds: [],
        scheduled: 0,
        published: 0,
        outcome: 'ran',
      };
      runs.push(current);
    }
    const updated: RoutineRun = { ...current };
    if (input.kind === 'drafted') {
      updated.postIds = [...new Set([...updated.postIds, ...input.postIds])];
    } else if (input.kind === 'scheduled') {
      updated.scheduled += input.postIds.length;
    } else {
      updated.published += input.postIds.length;
    }
    runs[runs.findIndex((x) => x.id === current!.id)] = updated;
    tx.update(loaded.ref, { runs: keep(runs), lastRunAt: Timestamp.fromMillis(now) });
    return { run: updated, ownerId: d.ownerId };
  });

  if (input.kind === 'drafted') {
    const batch = db.batch();
    for (const id of input.postIds) batch.update(db.collection('posts').doc(id), { routineId: input.routineId });
    await batch.commit();
  }

  await captureServer(ownerId, EVENTS.ROUTINE_RUN_RECORDED, {
    routine_id: input.routineId,
    phase: input.kind,
    client: run.client ?? input.client ?? null,
    posts: run.postIds.length,
    scheduled: run.scheduled,
    published: run.published,
  });
}

// ── Missed runs (hourly cron) ───────────────────────────────────────────────

/**
 * Settle the latest due time of every active routine that is past its grace
 * window: if no run came for it, record a missed run. One query for the
 * active routines, and a write only when something is settled. Then the
 * once-a-day email digest of those misses (`sendRoutineMissDigests`).
 */
export async function markMissedRoutineRuns(now: number = Date.now()): Promise<{ checked: number; missed: number; settled: number; queued: number; warned: number; digests: number }> {
  const snap = await getAdminDb().collection(ROUTINES_COLLECTION).where('status', '==', 'active').limit(1000).get();
  /** Each checked routine as this pass left it, for the digest. */
  const checked = new Map<string, RoutineDoc>();
  let warned = 0;
  let missed = 0;
  let settled = 0;
  let queued = 0;
  // A downgrade first: routines past the owner's plan are paused, not checked.
  const pausedForPlan = new Set<string>();
  for (const ownerId of new Set(snap.docs.map((x) => (x.data() as RoutineDoc).ownerId))) {
    try {
      for (const id of await enforceRoutineLimit(ownerId, now)) pausedForPlan.add(id);
    } catch (error) {
      await reportServerError(error, 'cron.routine_plan_limit', { distinctId: ownerId });
    }
  }
  for (const docSnap of snap.docs) {
    if (pausedForPlan.has(docSnap.id)) continue;
    const d = docSnap.data() as RoutineDoc;
    const anchor = tsMs(d.createdAt) ?? now;

    // Antwork-started runs that ended without an answer: sent but never picked
    // up, or still `firing` after the queue gave up retrying.
    const settledRuns = settleStaleFires(d.runs ?? [], now);
    if (settledRuns.changed.length) {
      await docSnap.ref.update({ runs: keep(settledRuns.runs) });
      settled += settledRuns.changed.length;
      for (const r of settledRuns.changed) {
        await captureServer(d.ownerId, r.outcome === 'no_callback' ? EVENTS.ROUTINE_RUN_MISSED : EVENTS.ROUTINE_FIRE_FAILED, {
          routine_id: docSnap.id,
          workspace_id: d.workspaceId,
          due_at: r.dueAt !== null ? new Date(r.dueAt).toISOString() : null,
          trigger: r.trigger ?? null,
          ...routineAlertProps(d, r.dueAt, r.outcome === 'no_callback' ? 'no_callback' : r.fireError ?? 'gave_up'),
        });
        await logRoutineRunFailure({
          routineId: docSnap.id,
          doc: d,
          outcome: r.outcome === 'no_callback' ? 'no_callback' : 'fire_failed',
          reason: r.outcome === 'no_callback' ? 'no_callback' : r.fireError ?? 'gave_up',
          dueAt: r.dueAt,
        });
      }
    }
    const runs = settledRuns.runs;
    checked.set(docSnap.id, { ...d, runs: keep(runs) });

    // A safety net for Antwork-started routines: the task for the next due
    // time exists (an enqueue that failed, or a due time beyond Cloud Tasks'
    // 30-day reach when it was last scheduled). A repeat is a no-op.
    if (isAntworkStarted(d.trigger) && (await scheduleNextFire(docSnap.id, d, now)) !== null) queued++;

    // Ahead of a ChatGPT routine's next run: is ChatGPT still subscribed? Its
    // own catch, so a failed look-ahead never stops the missed-run check below.
    try {
      if ((await checkRoutineListening(docSnap.id, docSnap.ref, d, now)) === 'warned') warned++;
    } catch (error) {
      await reportServerError(error, 'cron.routine_listen_check', { distinctId: d.ownerId });
    }

    const due = lastDueAtOrBefore(d.cadence, anchor, now - RUN_GRACE_MS);
    if (due === null || due < anchor || due <= (d.lastCheckedDueAt ?? 0)) continue;
    if (ranFor(runs, due)) {
      await docSnap.ref.update({ lastCheckedDueAt: due });
      continue;
    }
    const missedRun: RoutineRun = {
      id: randomUUID(),
      dueAt: due,
      startedAt: null,
      client: null,
      postIds: [],
      scheduled: 0,
      published: 0,
      outcome: 'missed',
      ...(isAntworkStarted(d.trigger) ? { trigger: d.trigger!.kind, fireError: 'not_sent' } : {}),
    };
    await docSnap.ref.update({ runs: keep([...runs, missedRun]), lastCheckedDueAt: due });
    checked.set(docSnap.id, { ...d, runs: keep([...runs, missedRun]) });
    missed++;
    await captureServer(d.ownerId, EVENTS.ROUTINE_RUN_MISSED, {
      routine_id: docSnap.id,
      workspace_id: d.workspaceId,
      due_at: new Date(due).toISOString(),
      mode: d.mode,
      trigger: d.trigger?.kind ?? 'own_scheduler',
      ...routineAlertProps(d, due, isAntworkStarted(d.trigger) ? 'not_sent' : null),
    });
    await logRoutineRunFailure({
      routineId: docSnap.id,
      doc: d,
      outcome: 'missed',
      reason: isAntworkStarted(d.trigger) ? 'not_sent' : 'missed',
      dueAt: due,
    });
  }
  const digests = await sendRoutineMissDigests([...checked].map(([id, doc]) => ({ id, doc })), now);
  return { checked: snap.size, missed, settled, queued, warned, digests };
}

/**
 * Pure: `fired` runs the AI never picked up within the callback window become
 * `no_callback`; `firing` runs past the give-up time (the queue stopped
 * retrying) become `fire_failed`.
 */
export function settleStaleFires(runs: RoutineRun[], now: number): { runs: RoutineRun[]; changed: RoutineRun[] } {
  const changed: RoutineRun[] = [];
  const next = runs.map((r) => {
    if (r.outcome === 'fired' && now - (r.firedAt ?? r.dueAt ?? now) > CALLBACK_WINDOW_MS) {
      const u: RoutineRun = { ...r, outcome: 'no_callback' };
      changed.push(u);
      return u;
    }
    if (r.outcome === 'firing' && r.dueAt !== null && now - r.dueAt > FIRE_GIVE_UP_MS && (r.firingUntil ?? 0) < now) {
      const u: RoutineRun = { ...r, outcome: 'fire_failed', fireError: r.fireError ?? 'gave_up', firingUntil: null };
      changed.push(u);
      return u;
    }
    return r;
  });
  return { runs: next, changed };
}
