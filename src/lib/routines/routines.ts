import { randomUUID } from 'crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { canInWorkspace, isWorkspaceMember, workspaceBillingOwner } from '@/lib/workspace-access';
import { ownerRoutineLimit } from '@/lib/billing/analytics-access';
import { billingUrl } from '@/lib/billing/limit-reply';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import {
  lastDueAtOrBefore,
  nextDueAfter,
  validateRoutineFields,
  type RoutineCadence,
  type RoutineFields,
  type RoutineMode,
} from './cadence';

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

export interface RoutineRun {
  id: string;
  /** The due time it ran for (ms), or null for a run outside the cadence. */
  dueAt: number | null;
  /** When the AI started it (ms); null for a missed run. */
  startedAt: number | null;
  client: string | null;
  postIds: string[];
  scheduled: number;
  published: number;
  outcome: 'ran' | 'missed';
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
  | 'routine_run_full';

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
  outcome: 'ran' | 'missed';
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
  createdAt: string | null;
  lastRunAt: string | null;
  nextDueAt: string | null;
  /** The latest run, or null before the first. */
  lastRun: PublicRoutineRun | null;
  /** Missed runs among the kept ones. */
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
  };
}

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
    createdAt: iso(tsMs(d.createdAt)),
    lastRunAt: iso(tsMs(d.lastRunAt)),
    nextDueAt: d.status === 'active' ? iso(nextDueAfter(d.cadence, anchor, now)) : null,
    lastRun: runs.length ? serializeRun(runs[runs.length - 1]) : null,
    missedRuns: runs.filter((r) => r.outcome === 'missed').length,
    runs: runs.reverse().map(serializeRun),
  };
}

/** The due time a run starting at `now` is for: the nearest one it is early or late for, if any. */
export function dueAtForRun(cadence: RoutineCadence, anchorMs: number, now: number): number | null {
  const due = lastDueAtOrBefore(cadence, anchorMs, now + RUN_EARLY_MS);
  return due !== null && due >= now - RUN_GRACE_MS ? due : null;
}

/** The run still open at `now` (started within `RUN_OPEN_MS`), if any. */
export function openRun(runs: RoutineRun[], now: number): RoutineRun | null {
  for (let i = runs.length - 1; i >= 0; i--) {
    const r = runs[i];
    if (r.outcome === 'ran' && r.startedAt !== null && now - r.startedAt <= RUN_OPEN_MS) return r;
  }
  return null;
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

const notFound = (routineId: string) => refuse('routine_not_found', `No routine \`${routineId}\` in this workspace.`);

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

export async function createRoutine(userId: string, workspaceId: string, input: Record<string, unknown>) {
  const gate = await workspaceGate(userId, workspaceId, true);
  if (gate) return gate;
  const checked = validateRoutineFields(input);
  if (!checked.ok) return refuse(checked.code, checked.message, { param: checked.param });
  const fields = checked.fields as RoutineFields;
  const accounts = await accountsGate(workspaceId, fields.accountIds);
  if (accounts) return accounts;

  const db = getAdminDb();
  const ownerId = await workspaceBillingOwner(workspaceId, userId);
  const limit = await ownerRoutineLimit(ownerId);
  if (limit !== null) {
    const owned = await db.collection(ROUTINES_COLLECTION).where('ownerId', '==', ownerId).get();
    if (owned.size >= limit) {
      return refuse(
        'routine_limit_reached',
        `The Free plan keeps ${limit} routine. Every paid plan keeps as many as you like: ${billingUrl('routines')}`,
        { upgradeUrl: billingUrl('routines') },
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
  };
  const ref = db.collection(ROUTINES_COLLECTION).doc();
  await ref.set(doc);
  await captureServer(userId, EVENTS.ROUTINE_CREATED, {
    routine_id: ref.id,
    workspace_id: workspaceId,
    mode: fields.mode,
    cadence_kind: fields.cadence.kind,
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
    patch.status = input.status;
    // A resumed routine is not blamed for the runs it skipped while paused.
    if (input.status === 'active') patch.lastCheckedDueAt = Date.now();
  }
  if (patch.cadence) patch.lastCheckedDueAt = Date.now();
  const next = { ...patch, updatedAt: Timestamp.now() };
  await loaded.ref.update(next);
  return { ok: true as const, routine: serializeRoutine(routineId, { ...loaded.doc, ...next }) };
}

export async function deleteRoutine(userId: string, workspaceId: string, routineId: string) {
  const gate = await workspaceGate(userId, workspaceId, true);
  if (gate) return gate;
  const loaded = await loadRoutine(routineId);
  if (!loaded || loaded.doc.workspaceId !== workspaceId) return notFound(routineId);
  await loaded.ref.delete();
  return { ok: true as const };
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
  if (!loaded || loaded.doc.workspaceId !== input.workspaceId) return notFound(input.routineId);
  if (loaded.doc.status !== 'active') {
    return refuse('routine_paused', `Routine "${loaded.doc.name}" is paused in Antwork, so this run does nothing. The user can resume it on the Routines page.`);
  }

  const db = getAdminDb();
  const { doc, run, started } = await db.runTransaction(async (tx) => {
    const snap = await tx.get(loaded.ref);
    const d = snap.data() as RoutineDoc;
    const runs = [...(d.runs ?? [])];
    let current = openRun(runs, now);
    let isNew = false;
    if (!current) {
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
    if (!current) {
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
 * active routines, and a write only when something is settled.
 */
export async function markMissedRoutineRuns(now: number = Date.now()): Promise<{ checked: number; missed: number }> {
  const snap = await getAdminDb().collection(ROUTINES_COLLECTION).where('status', '==', 'active').limit(1000).get();
  let missed = 0;
  for (const docSnap of snap.docs) {
    const d = docSnap.data() as RoutineDoc;
    const anchor = tsMs(d.createdAt) ?? now;
    const due = lastDueAtOrBefore(d.cadence, anchor, now - RUN_GRACE_MS);
    if (due === null || due < anchor || due <= (d.lastCheckedDueAt ?? 0)) continue;
    const runs = d.runs ?? [];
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
    };
    await docSnap.ref.update({ runs: keep([...runs, missedRun]), lastCheckedDueAt: due });
    missed++;
    await captureServer(d.ownerId, EVENTS.ROUTINE_RUN_MISSED, {
      routine_id: docSnap.id,
      workspace_id: d.workspaceId,
      due_at: new Date(due).toISOString(),
      mode: d.mode,
    });
  }
  return { checked: snap.size, missed };
}
