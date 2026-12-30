import { Timestamp, type DocumentSnapshot } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { isDocumentId } from '@/lib/firestore-ids';
import { canInWorkspace, workspaceBillingOwner } from '@/lib/workspace-access';
import { ownerHasRecurring } from '@/lib/billing/analytics-access';
import { billingUrl } from '@/lib/billing/limit-reply';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { parsePostingSettings } from '@/lib/posts/posting-settings';
import {
  describeRepeat,
  firstOccurrence,
  parseEvergreenPerWeek,
  parseRepeatRule,
  parseVariants,
  recurrenceAllowedOn,
  type RecurrenceKind,
  type RecurrenceStatus,
  type RepeatRule,
} from './rule';

/**
 * Recurrences: one document per source post (`recurrences/{postId}`), so a
 * post repeats or is evergreen, never both, and setting it twice is an update.
 *
 * The document holds the rule and the bookkeeping, not the copy: the cron reads
 * the source post each time it makes the next one, so an edit to the source
 * carries into what follows, and a deleted source ends the recurrence.
 */

export const RECURRENCES = 'recurrences';

type Json = Record<string, unknown>;
type Surface = 'web' | 'mcp' | 'api';

export interface RecurrenceView {
  id: string;
  sourcePostId: string;
  workspaceId: string;
  kind: RecurrenceKind;
  status: RecurrenceStatus;
  /** Why it is paused or ended, when Antwork did it: `plan`, `source_deleted`, `finished`. */
  statusReason?: string;
  platform: string;
  accountId: string;
  repeat?: RepeatRule & { description: string };
  nextAt?: string;
  evergreenPerWeek?: number;
  /** Posts made so far. */
  made: number;
  variants: string[];
  lastScheduledFor?: string;
  lastPostId?: string;
  lastSkip?: { reason: string; message?: string; at: string };
  createdAt?: string;
  /** Said at setup and on read, not stored: why an active evergreen queue will send nothing yet. */
  notice?: RecurrenceNotice;
}

/**
 * An evergreen queue on an account with no posting slots is allowed, but the
 * fill only sends into those slots (`resolveNextSlot`, no fallback), so nothing
 * goes out until they are set (#3427). `nextStep` names the field that fixes it.
 */
export interface RecurrenceNotice {
  code: 'no_posting_slots';
  message: string;
  nextStep: 'posting.slots';
  connectionsUrl: string;
}

export type RecurrenceRefusal =
  | { kind: 'post_not_found' }
  | { kind: 'recurrence_not_found' }
  | { kind: 'forbidden' }
  /** `workspaceId`: the upgrade link opens that workspace's Plan & billing settings. */
  | { kind: 'requires_upgrade'; workspaceId?: string }
  | { kind: 'unsupported_platform'; platform: string }
  | { kind: 'not_bound' }
  | { kind: 'needs_scheduled_post' }
  | { kind: 'invalid'; message: string };

export type RecurrenceOutcome =
  | { ok: true; recurrence: RecurrenceView | null }
  | { ok: false; refusal: RecurrenceRefusal };

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const iso = (v: unknown): string | undefined => (v instanceof Timestamp ? v.toDate().toISOString() : undefined);

export function recurrenceView(id: string, d: Json): RecurrenceView {
  const repeat = isObject(d.repeat) ? (d.repeat as unknown as RepeatRule) : undefined;
  const skip = isObject(d.lastSkip) ? d.lastSkip : undefined;
  return {
    id,
    sourcePostId: String(d.sourcePostId ?? id),
    workspaceId: String(d.workspaceId ?? ''),
    kind: d.kind === 'evergreen' ? 'evergreen' : 'repeat',
    status: d.status === 'paused' || d.status === 'ended' ? d.status : 'active',
    ...(typeof d.statusReason === 'string' ? { statusReason: d.statusReason } : {}),
    platform: String(d.platform ?? ''),
    accountId: String(d.accountId ?? ''),
    ...(repeat ? { repeat: { ...repeat, description: describeRepeat(repeat) } } : {}),
    ...(iso(d.nextAt) ? { nextAt: iso(d.nextAt) } : {}),
    ...(typeof d.evergreenPerWeek === 'number' ? { evergreenPerWeek: d.evergreenPerWeek } : {}),
    made: typeof d.made === 'number' ? d.made : 0,
    variants: Array.isArray(d.variants) ? (d.variants as unknown[]).filter((v): v is string => typeof v === 'string') : [],
    ...(iso(d.lastScheduledFor) ? { lastScheduledFor: iso(d.lastScheduledFor) } : {}),
    ...(typeof d.lastPostId === 'string' ? { lastPostId: d.lastPostId } : {}),
    ...(skip && typeof skip.reason === 'string'
      ? {
          lastSkip: {
            reason: skip.reason,
            ...(typeof skip.message === 'string' ? { message: skip.message } : {}),
            at: iso(skip.at) ?? '',
          },
        }
      : {}),
    ...(iso(d.createdAt) ? { createdAt: iso(d.createdAt) } : {}),
  };
}

/** A refusal as an HTTP answer, shared by the web, internal (MCP) and REST routes. */
export function recurrenceRefusalAnswer(refusal: RecurrenceRefusal): {
  status: number;
  code: string;
  message: string;
  upgradeUrl?: string;
} {
  switch (refusal.kind) {
    case 'post_not_found':
      return { status: 404, code: 'post_not_found', message: 'Post not found.' };
    case 'recurrence_not_found':
      return { status: 404, code: 'recurrence_not_found', message: 'This post does not repeat and is not evergreen.' };
    case 'forbidden':
      return { status: 403, code: 'forbidden', message: 'You do not have access to this post.' };
    case 'requires_upgrade': {
      const upgradeUrl = billingUrl('recurring', { plan: 'builder', reason: 'recurring', workspaceId: refusal.workspaceId });
      return {
        status: 402,
        code: 'recurring_requires_upgrade',
        message: `Recurring and evergreen posts are part of every paid plan, and this workspace's owner is on Free. Upgrade: ${upgradeUrl}`,
        upgradeUrl,
      };
    }
    case 'unsupported_platform':
      return {
        status: 409,
        code: 'recurrence_unsupported_platform',
        message: `A ${refusal.platform} post cannot repeat: ${refusal.platform === 'tiktok' ? 'TikTok has the user confirm every post\'s settings themselves' : 'this network is not supported'}.`,
      };
    case 'not_bound':
      return { status: 409, code: 'post_not_bound', message: 'This post is not bound to one connected account, so it cannot repeat.' };
    case 'needs_scheduled_post':
      return {
        status: 409,
        code: 'repeat_needs_scheduled_post',
        message: 'Only a scheduled or published post can repeat: its time is where the repeats start. Schedule it first.',
      };
    case 'invalid':
      return { status: 400, code: 'invalid_recurrence', message: refusal.message };
  }
}

async function loadPost(postId: string, post?: Json): Promise<Json | null> {
  if (post) return post;
  if (!isDocumentId(postId)) return null;
  const snap = await getAdminDb().collection('posts').doc(postId).get();
  return snap.exists ? (snap.data() ?? null) : null;
}

/**
 * The caller may act on this workspace: a member whose role may send posts
 * (web; a recurrence schedules posts), or the workspace the route already
 * authenticated and role-checked (internal, REST).
 */
async function mayAct(actorId: string, postWorkspaceId: string, scopedWorkspaceId?: string): Promise<boolean> {
  if (scopedWorkspaceId) return scopedWorkspaceId === postWorkspaceId;
  return canInWorkspace(actorId, postWorkspaceId, 'send_post');
}

function postTime(post: Json): Date | null {
  for (const key of ['scheduledFor', 'publishedAt']) {
    const v = post[key];
    if (v instanceof Timestamp) return v.toDate();
    if (v instanceof Date) return v;
  }
  return null;
}

export interface SetRecurrenceInput {
  postId: string;
  actorId: string;
  /** Set by internal (MCP) and REST routes, which authenticated the workspace. The web checks membership. */
  workspaceId?: string;
  /** The post doc, when the caller already read it. */
  post?: Json;
  /** An object starts or changes a repeat; `null` stops it. Omitted: untouched. */
  repeat?: unknown;
  /** `true` adds the post to the evergreen queue; `false` takes it out. Omitted: untouched. */
  evergreen?: boolean;
  /** Evergreen posts per week on this account (all its evergreen posts share it). */
  evergreenPerWeek?: unknown;
  /** Alternate versions of the text, rotated per post. */
  variants?: unknown;
  surface: Surface;
  now?: Date;
}

/**
 * Start, change or stop a post's repeat, or add it to / take it out of the
 * evergreen queue. One door for the web, MCP and REST.
 */
export async function setRecurrence(input: SetRecurrenceInput): Promise<RecurrenceOutcome> {
  const now = input.now ?? new Date();
  const db = getAdminDb();
  const post = await loadPost(input.postId, input.post);
  if (!post) return { ok: false, refusal: { kind: 'post_not_found' } };
  const workspaceId = typeof post.workspaceId === 'string' ? post.workspaceId : '';
  if (!workspaceId || !(await mayAct(input.actorId, workspaceId, input.workspaceId))) {
    return { ok: false, refusal: input.workspaceId ? { kind: 'post_not_found' } : { kind: 'forbidden' } };
  }

  const ref = db.collection(RECURRENCES).doc(input.postId);
  const existingSnap = await ref.get();
  const existing = existingSnap.exists ? (existingSnap.data() ?? {}) : null;

  const wantsRepeat = input.repeat !== undefined && input.repeat !== null;
  const stopsRepeat = input.repeat === null;
  const wantsEvergreen = input.evergreen === true;
  const stopsEvergreen = input.evergreen === false;
  if (wantsRepeat && wantsEvergreen) {
    return { ok: false, refusal: { kind: 'invalid', message: 'A post either repeats or is evergreen, not both.' } };
  }

  // Stopping: delete the document. Nothing else to check.
  if ((stopsRepeat && existing?.kind === 'repeat') || (stopsEvergreen && existing?.kind === 'evergreen')) {
    if (!wantsRepeat && !wantsEvergreen) {
      await ref.delete();
      return { ok: true, recurrence: null };
    }
  }

  const variants = parseVariants(input.variants);
  if (!variants.ok) return { ok: false, refusal: { kind: 'invalid', message: variants.message } };

  if (!wantsRepeat && !wantsEvergreen) {
    // Only variants (or a pace) changed on an existing recurrence.
    if (!existing) {
      if (stopsRepeat || stopsEvergreen) return { ok: true, recurrence: null };
      return { ok: false, refusal: { kind: 'recurrence_not_found' } };
    }
    const patch: Json = { updatedAt: Timestamp.fromDate(now) };
    if (input.variants !== undefined) patch.variants = variants.value;
    if (input.evergreenPerWeek !== undefined && existing.kind === 'evergreen') {
      const pace = parseEvergreenPerWeek(input.evergreenPerWeek);
      if (!pace.ok) return { ok: false, refusal: { kind: 'invalid', message: pace.message } };
      patch.evergreenPerWeek = pace.value;
      await applyPaceToAccount(String(existing.accountId ?? ''), workspaceId, pace.value, input.postId);
    }
    await ref.update(patch);
    return { ok: true, recurrence: await withSlotsNotice(recurrenceView(input.postId, { ...existing, ...patch })) };
  }

  const accountId = typeof post.accountId === 'string' ? post.accountId : '';
  const platform = typeof post.platform === 'string' ? post.platform : '';
  if (!accountId || !platform) return { ok: false, refusal: { kind: 'not_bound' } };
  if (!recurrenceAllowedOn(platform)) return { ok: false, refusal: { kind: 'unsupported_platform', platform } };

  const ownerId = await workspaceBillingOwner(workspaceId, input.actorId);
  if (!(await ownerHasRecurring(ownerId))) return { ok: false, refusal: { kind: 'requires_upgrade', workspaceId } };

  const base: Json = {
    sourcePostId: input.postId,
    workspaceId,
    ownerId,
    createdBy: existing?.createdBy ?? input.actorId,
    accountId,
    platform,
    status: 'active',
    statusReason: null,
    variants: input.variants !== undefined ? variants.value : (existing?.variants ?? []),
    made: existing?.made ?? 0,
    createdVia: existing?.createdVia ?? input.surface,
    createdAt: existing?.createdAt ?? Timestamp.fromDate(now),
    updatedAt: Timestamp.fromDate(now),
  };

  let doc: Json;
  if (wantsRepeat) {
    const rule = parseRepeatRule(input.repeat, now);
    if (!rule.ok) return { ok: false, refusal: { kind: 'invalid', message: rule.message } };
    const anchor = postTime(post);
    if (!anchor || (post.status !== 'scheduled' && post.status !== 'published' && post.status !== 'pending_approval')) {
      return { ok: false, refusal: { kind: 'needs_scheduled_post' } };
    }
    doc = {
      ...base,
      kind: 'repeat',
      repeat: rule.value,
      nextAt: Timestamp.fromDate(firstOccurrence(anchor, rule.value, now)),
      evergreenPerWeek: null,
    };
  } else {
    const pace = parseEvergreenPerWeek(input.evergreenPerWeek ?? existing?.evergreenPerWeek);
    if (!pace.ok) return { ok: false, refusal: { kind: 'invalid', message: pace.message } };
    doc = {
      ...base,
      kind: 'evergreen',
      repeat: null,
      nextAt: null,
      evergreenPerWeek: pace.value,
      // The source itself counts as its last send, so it is not re-sent first.
      lastScheduledFor: existing?.lastScheduledFor ?? (postTime(post) ? Timestamp.fromDate(postTime(post)!) : null),
    };
    await applyPaceToAccount(accountId, workspaceId, pace.value, input.postId);
  }

  await ref.set(doc, { merge: true });
  if (!existing || existing.kind !== doc.kind) {
    await captureServer(
      input.actorId,
      EVENTS.RECURRENCE_CREATED,
      { kind: doc.kind as string, platform, post_id: input.postId, set_surface: input.surface },
      undefined,
      input.surface === 'mcp' ? { surface: 'mcp' } : undefined,
    );
  }
  const stored = (await ref.get()).data() ?? doc;
  return { ok: true, recurrence: await withSlotsNotice(recurrenceView(input.postId, stored)) };
}

/** The account's weekly posting slots, as `findNextPostingSlot` reads them. */
async function accountHasPostingSlots(accountId: string): Promise<boolean> {
  const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
  return Boolean(parsePostingSettings(snap.exists ? snap.data()?.posting : null)?.slots?.length);
}

/** An active evergreen view, with the `notice` when its account has no posting slots. */
async function withSlotsNotice(view: RecurrenceView): Promise<RecurrenceView> {
  if (view.kind !== 'evergreen' || view.status !== 'active' || !view.accountId) return view;
  if (await accountHasPostingSlots(view.accountId)) return view;
  const base = (process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
  return {
    ...view,
    notice: {
      code: 'no_posting_slots',
      message:
        'This account has no posting times, so its evergreen queue sends nothing yet: evergreen posts go only into ' +
        "the account's empty posting slots. The post stays in the queue. Set the slots on the web under Connections " +
        "(the account's posting schedule, `connectionsUrl`), through update_workspace(account_posting={...}) or " +
        'PATCH /api/v1/accounts/{id} with `posting.slots`.',
      nextStep: 'posting.slots',
      connectionsUrl: `${base}/workspace/${view.workspaceId}/connections`,
    },
  };
}

/** Every evergreen post on one account shares one pace: the last one set. */
async function applyPaceToAccount(accountId: string, workspaceId: string, perWeek: number, exceptId: string): Promise<void> {
  if (!accountId) return;
  const snap = await getAdminDb()
    .collection(RECURRENCES)
    .where('accountId', '==', accountId)
    .where('kind', '==', 'evergreen')
    .get();
  const writes = snap.docs.filter(
    (d) => d.id !== exceptId && d.data().workspaceId === workspaceId && d.data().evergreenPerWeek !== perWeek,
  );
  await Promise.all(writes.map((d) => d.ref.update({ evergreenPerWeek: perWeek })));
}

export async function getRecurrence(postId: string): Promise<RecurrenceView | null> {
  if (!isDocumentId(postId)) return null;
  const snap = await getAdminDb().collection(RECURRENCES).doc(postId).get();
  return snap.exists ? withSlotsNotice(recurrenceView(snap.id, snap.data() ?? {})) : null;
}

/** A workspace's recurrences, repeats first, then evergreen; ended ones last. */
export async function listRecurrences(workspaceId: string): Promise<RecurrenceView[]> {
  const snap = await getAdminDb().collection(RECURRENCES).where('workspaceId', '==', workspaceId).limit(500).get();
  const rank = (r: RecurrenceView) => (r.status === 'ended' ? 2 : r.status === 'paused' ? 1 : 0);
  return snap.docs
    .map((d: DocumentSnapshot) => recurrenceView(d.id, d.data() ?? {}))
    .sort((a, b) => rank(a) - rank(b) || (a.kind === b.kind ? 0 : a.kind === 'repeat' ? -1 : 1) || (a.nextAt ?? '').localeCompare(b.nextAt ?? ''));
}

/**
 * Pause or resume a recurrence. Resuming a repeat whose next time has passed
 * picks the next step of its rhythm from now, not a catch-up burst; resuming
 * one Antwork paused for the plan checks the plan again.
 */
export async function setRecurrenceStatus(input: {
  id: string;
  actorId: string;
  workspaceId?: string;
  status: 'active' | 'paused';
  now?: Date;
}): Promise<RecurrenceOutcome> {
  const now = input.now ?? new Date();
  if (!isDocumentId(input.id)) return { ok: false, refusal: { kind: 'recurrence_not_found' } };
  const ref = getAdminDb().collection(RECURRENCES).doc(input.id);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, refusal: { kind: 'recurrence_not_found' } };
  const d = snap.data() ?? {};
  const workspaceId = String(d.workspaceId ?? '');
  if (!(await mayAct(input.actorId, workspaceId, input.workspaceId))) {
    return { ok: false, refusal: input.workspaceId ? { kind: 'recurrence_not_found' } : { kind: 'forbidden' } };
  }
  const patch: Json = { status: input.status, statusReason: null, updatedAt: Timestamp.fromDate(now) };
  if (input.status === 'active') {
    if (!(await ownerHasRecurring(String(d.ownerId ?? '')))) return { ok: false, refusal: { kind: 'requires_upgrade', workspaceId } };
    if (d.kind === 'repeat' && isObject(d.repeat)) {
      const rule = d.repeat as unknown as RepeatRule;
      const next = d.nextAt instanceof Timestamp ? d.nextAt.toDate() : now;
      if (next.getTime() <= now.getTime()) {
        patch.nextAt = Timestamp.fromDate(firstOccurrence(next, rule, now));
      }
    }
  }
  await ref.update(patch);
  return { ok: true, recurrence: await withSlotsNotice(recurrenceView(input.id, { ...d, ...patch })) };
}

export async function deleteRecurrence(input: { id: string; actorId: string; workspaceId?: string }): Promise<RecurrenceOutcome> {
  if (!isDocumentId(input.id)) return { ok: false, refusal: { kind: 'recurrence_not_found' } };
  const ref = getAdminDb().collection(RECURRENCES).doc(input.id);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, refusal: { kind: 'recurrence_not_found' } };
  if (!(await mayAct(input.actorId, String(snap.data()?.workspaceId ?? ''), input.workspaceId))) {
    return { ok: false, refusal: input.workspaceId ? { kind: 'recurrence_not_found' } : { kind: 'forbidden' } };
  }
  await ref.delete();
  return { ok: true, recurrence: null };
}
