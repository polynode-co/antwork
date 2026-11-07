import { Timestamp, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { ownerHasRecurring } from '@/lib/billing/analytics-access';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { log } from '@/lib/log';
import { createPosts, type TargetResult } from '@/lib/posts/create-posts';
import { resolveNextSlot } from '@/lib/posts/next-slot';
import { RECURRENCES } from './store';
import {
  evergreenSpacingMs,
  nextOccurrence,
  occurrenceText,
  recurrenceAllowedOn,
  repeatFinished,
  DEFAULT_EVERGREEN_PER_WEEK,
  type RepeatRule,
} from './rule';

/**
 * The hourly half of recurring posts: make each repeat's next post once it is
 * due, and fill each account's next empty posting slot from its evergreen
 * queue. Called by `retry-our-side-failures`, the hourly cron, so there is no
 * new scheduler.
 *
 * Lazy by design: a repeat holds one future post at a time (its next one,
 * written up to `REPEAT_LOOKAHEAD_MS` ahead so it shows in the calendar), and
 * an evergreen account holds at most one evergreen post ahead. Each is a
 * normal post made by `createPosts`, so a refusal (the plan's post limit, the
 * account's daily cap, X/Threads' duplicate rule) skips that one occurrence
 * with its reason and the rule carries on; nothing is forced through.
 */

/** How far ahead a repeat's next post is written. */
export const REPEAT_LOOKAHEAD_MS = 48 * 60 * 60 * 1000;
/** A due time this far in the past was missed (the cron did not run): skipped, not sent late. */
const MISSED_GRACE_MS = 60 * 60 * 1000;
/** The soonest a post made now is scheduled, so its Cloud Task is never in the past. */
const MIN_LEAD_MS = 2 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const REPEAT_BATCH = 50;
const EVERGREEN_BATCH = 500;
/** Evergreen candidates tried per account per run, when the duplicate rule refuses the first. */
const EVERGREEN_TRIES = 3;
/** Evergreen fills run every this many hours: its pace is days, and each run reads every active item. */
export const EVERGREEN_EVERY_HOURS = 6;

type Json = Record<string, unknown>;

export interface RecurrenceRun {
  repeatsDue: number;
  repeatPosts: number;
  evergreenAccounts: number;
  evergreenPosts: number;
  skipped: number;
}

const toDate = (v: unknown): Date | null => (v instanceof Timestamp ? v.toDate() : null);

async function skip(
  ref: FirebaseFirestore.DocumentReference,
  d: Json,
  reason: string,
  message: string | undefined,
  now: Date,
  extra: Json = {},
): Promise<void> {
  await ref.update({ lastSkip: { reason, ...(message ? { message: message.slice(0, 300) } : {}), at: Timestamp.fromDate(now) }, ...extra });
  await captureServer(String(d.createdBy ?? d.ownerId ?? ''), EVENTS.RECURRENCE_OCCURRENCE_SKIPPED, {
    kind: String(d.kind ?? ''),
    platform: String(d.platform ?? ''),
    reason,
  });
}

/** Antwork pauses or ends a recurrence itself: the plan lapsed, the source is gone, the rule ran out. */
async function stop(ref: FirebaseFirestore.DocumentReference, status: 'paused' | 'ended', reason: string, now: Date) {
  await ref.update({ status, statusReason: reason, updatedAt: Timestamp.fromDate(now) });
}

/** One occurrence of a recurrence, through `createPosts`. */
async function makePost(d: Json, source: Json, recurrenceId: string, at: Date, index: number): Promise<TargetResult | null> {
  const accountId = String(d.accountId);
  const content = (source.content && typeof source.content === 'object' ? source.content : {}) as Json;
  const text = occurrenceText(typeof content.text === 'string' ? content.text : '', d.variants as string[] | undefined, index);
  const meta = source.platformMetadata && typeof source.platformMetadata === 'object' ? (source.platformMetadata as Json) : undefined;
  const result = await createPosts({
    ownerId: String(d.createdBy ?? d.ownerId),
    workspaceId: String(d.workspaceId),
    entries: [{ ref: accountId, text, ...(meta ? { platformMetadata: meta } : {}) }],
    content: { ...content, text },
    scheduledDate: at,
    isDraft: false,
    publishNow: false,
    status: 'scheduled',
    createdVia: d.createdVia === 'mcp' || d.createdVia === 'api' ? d.createdVia : 'web',
    surface: 'recurrence',
    requireResolvedAccount: true,
  });
  const target = result.posts[0] ?? null;
  if (target?.status === 'queued' && target.postId) {
    await getAdminDb().collection('posts').doc(target.postId).update({ recurrenceId });
  }
  return target;
}

async function readSource(d: Json, id: string): Promise<Json | null> {
  const snap = await getAdminDb().collection('posts').doc(String(d.sourcePostId ?? id)).get();
  return snap.exists ? (snap.data() ?? null) : null;
}

/** The common gates: the plan, the platform, the source post. `null` means go ahead. */
async function gate(doc: QueryDocumentSnapshot, now: Date): Promise<{ source: Json } | null> {
  const d = doc.data();
  if (!(await ownerHasRecurring(String(d.ownerId ?? '')))) {
    await stop(doc.ref, 'paused', 'plan', now);
    await skip(doc.ref, d, 'plan', 'The workspace owner is on Free; recurring posts are on paid plans.', now);
    return null;
  }
  if (!recurrenceAllowedOn(String(d.platform ?? ''))) {
    await stop(doc.ref, 'ended', 'unsupported_platform', now);
    return null;
  }
  const source = await readSource(d, doc.id);
  if (!source) {
    await stop(doc.ref, 'ended', 'source_deleted', now);
    await skip(doc.ref, d, 'source_deleted', undefined, now);
    return null;
  }
  return { source };
}

export async function runRepeats(now: Date = new Date()): Promise<Pick<RecurrenceRun, 'repeatsDue' | 'repeatPosts' | 'skipped'>> {
  const snap = await getAdminDb()
    .collection(RECURRENCES)
    .where('kind', '==', 'repeat')
    .where('status', '==', 'active')
    .where('nextAt', '<=', Timestamp.fromMillis(now.getTime() + REPEAT_LOOKAHEAD_MS))
    .orderBy('nextAt', 'asc')
    .limit(REPEAT_BATCH)
    .get();

  let repeatPosts = 0;
  let skipped = 0;
  for (const doc of snap.docs) {
    const d = doc.data();
    const rule = d.repeat as RepeatRule | undefined;
    const at = toDate(d.nextAt);
    if (!rule || !at) continue;
    const made = typeof d.made === 'number' ? d.made : 0;
    const next = nextOccurrence(at, rule);
    const advance: Json = { nextAt: Timestamp.fromDate(next), updatedAt: Timestamp.fromDate(now) };

    try {
      const gated = await gate(doc, now);
      if (!gated) {
        skipped++;
        continue;
      }
      if (at.getTime() < now.getTime() - MISSED_GRACE_MS) {
        await skip(doc.ref, d, 'missed', undefined, now, advance);
        skipped++;
      } else {
        const when = new Date(Math.max(at.getTime(), now.getTime() + MIN_LEAD_MS));
        const target = await makePost(d, gated.source, doc.id, when, made);
        if (target?.status === 'queued') {
          Object.assign(advance, {
            made: made + 1,
            lastScheduledFor: Timestamp.fromDate(when),
            lastPostId: target.postId ?? null,
            lastSkip: null,
          });
          await doc.ref.update(advance);
          await captureServer(String(d.createdBy ?? d.ownerId ?? ''), EVENTS.RECURRENCE_OCCURRENCE_CREATED, {
            platform: String(d.platform ?? ''),
            post_id: target.postId ?? '',
            occurrence: made + 1,
          });
          repeatPosts++;
        } else if (target?.status === 'rejected') {
          // A refusal is this occurrence's; the rhythm carries on.
          await skip(doc.ref, d, String(target.reason ?? 'rejected'), target.error, now, advance);
          skipped++;
        } else {
          // `failed` (our side: the task could not be created): try again next run.
          skipped++;
          continue;
        }
      }
      if (repeatFinished(rule, typeof advance.made === 'number' ? advance.made : made, next)) {
        await stop(doc.ref, 'ended', 'finished', now);
      }
    } catch (error) {
      // error-reporting: log-only — one recurrence failing must not stop the
      // others; the cron's own catch reports a run that breaks as a whole, and
      // this one is retried next hour with its time unchanged.
      log.warn('recurrence occurrence failed', { recurrenceId: doc.id, error: error instanceof Error ? error.message : String(error) });
      skipped++;
    }
  }
  return { repeatsDue: snap.size, repeatPosts, skipped };
}

export async function runEvergreen(now: Date = new Date()): Promise<Pick<RecurrenceRun, 'evergreenAccounts' | 'evergreenPosts' | 'skipped'>> {
  const snap = await getAdminDb()
    .collection(RECURRENCES)
    .where('kind', '==', 'evergreen')
    .where('status', '==', 'active')
    .limit(EVERGREEN_BATCH)
    .get();

  const byAccount = new Map<string, QueryDocumentSnapshot[]>();
  for (const doc of snap.docs) {
    const key = `${doc.data().workspaceId}/${doc.data().accountId}`;
    byAccount.set(key, [...(byAccount.get(key) ?? []), doc]);
  }

  let evergreenPosts = 0;
  let skipped = 0;
  for (const docs of byAccount.values()) {
    try {
      const filled = await fillAccount(docs, now);
      if (filled === 'filled') evergreenPosts++;
      else if (filled === 'skipped') skipped++;
    } catch (error) {
      // error-reporting: log-only — as for repeats: one account failing must
      // not stop the others, and it is tried again at the next fill.
      log.warn('evergreen fill failed', {
        accountId: String(docs[0].data().accountId ?? ''),
        error: error instanceof Error ? error.message : String(error),
      });
      skipped++;
    }
  }
  return { evergreenAccounts: byAccount.size, evergreenPosts, skipped };
}

/** One account: is an evergreen post due, and which one. */
async function fillAccount(docs: QueryDocumentSnapshot[], now: Date): Promise<'filled' | 'waiting' | 'skipped'> {
  const items = docs.map((doc) => ({ doc, d: doc.data(), last: toDate(doc.data().lastScheduledFor) }));
  const perWeek = Math.max(...items.map((i) => (typeof i.d.evergreenPerWeek === 'number' ? i.d.evergreenPerWeek : DEFAULT_EVERGREEN_PER_WEEK)));
  const lastTimes = items.map((i) => i.last?.getTime() ?? 0);
  const latest = Math.max(0, ...lastTimes);
  // One evergreen post ahead at a time, and the week's pace.
  if (latest > now.getTime()) return 'waiting';
  if (latest > now.getTime() - evergreenSpacingMs(perWeek)) return 'waiting';
  if (lastTimes.filter((t) => t > now.getTime() - WEEK_MS).length >= perWeek) return 'waiting';

  const first = items[0];
  const slot = await resolveNextSlot({
    workspaceId: String(first.d.workspaceId),
    accountId: String(first.d.accountId),
    platform: String(first.d.platform),
  });
  if (!slot.ok) {
    await skip(first.doc.ref, first.d, slot.code, slot.message, now);
    return 'skipped';
  }

  // Least recently sent first; never sent before that.
  const order = [...items].sort((a, b) => (a.last?.getTime() ?? 0) - (b.last?.getTime() ?? 0));
  for (const item of order.slice(0, EVERGREEN_TRIES)) {
    const gated = await gate(item.doc, now);
    if (!gated) continue;
    const made = typeof item.d.made === 'number' ? item.d.made : 0;
    const at = new Date(Math.max(slot.at.getTime(), now.getTime() + MIN_LEAD_MS));
    const target = await makePost(item.d, gated.source, item.doc.id, at, made);
    if (target?.status === 'queued') {
      await item.doc.ref.update({
        made: made + 1,
        lastScheduledFor: Timestamp.fromDate(at),
        lastPostId: target.postId ?? null,
        lastSkip: null,
        updatedAt: Timestamp.fromDate(now),
      });
      await captureServer(String(item.d.createdBy ?? item.d.ownerId ?? ''), EVENTS.EVERGREEN_SLOT_FILLED, {
        platform: String(item.d.platform ?? ''),
        post_id: target.postId ?? '',
        occurrence: made + 1,
      });
      return 'filled';
    }
    const reason = String(target?.reason ?? target?.status ?? 'failed');
    await skip(item.doc.ref, item.d, reason, target?.error, now);
    // Only the duplicate rule is about this post; anything else (a cap, the
    // plan's limit) refuses every candidate the same way.
    if (reason !== 'duplicate_post') return 'skipped';
  }
  return 'skipped';
}

/** Both halves, for the hourly cron. Evergreen fills only every `EVERGREEN_EVERY_HOURS`. */
export async function runRecurrences(now: Date = new Date()): Promise<RecurrenceRun> {
  const repeats = await runRepeats(now);
  const evergreen =
    now.getUTCHours() % EVERGREEN_EVERY_HOURS === 0
      ? await runEvergreen(now)
      : { evergreenAccounts: 0, evergreenPosts: 0, skipped: 0 };
  return {
    repeatsDue: repeats.repeatsDue,
    repeatPosts: repeats.repeatPosts,
    evergreenAccounts: evergreen.evergreenAccounts,
    evergreenPosts: evergreen.evergreenPosts,
    skipped: repeats.skipped + evergreen.skipped,
  };
}
