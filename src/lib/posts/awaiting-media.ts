/**
 * A ChatGPT send that waits for its image (#3555).
 *
 * ChatGPT often cannot hand Antwork the image it generated: its code sandbox
 * cannot reach the upload address, and it may refuse to pass the file as
 * `add_media(file=...)`. The draft then sits without media and nothing goes
 * out, which hits unattended routines hardest. Decided 2026-11-28: when a ChatGPT draft's
 * image cannot be
 * transferred, the person gets a one-tap link for that draft (in the chat and
 * by email) and the post they approved publishes as soon as they add the image.
 *
 * The approval is the send itself: `publish_post` / `schedule_post` from
 * ChatGPT, once the user said yes. It is held here, on the post, when
 *
 * - the platform needs media and the send was refused `media_required`
 *   (`holdOnRefusal`), or
 * - the platform takes text alone but an upload address minted for this post
 *   went unused, so the image the AI was adding never came (`holdBeforeSend`):
 *   sending it bare is not what the person approved.
 *
 * The hold (`awaitingMedia` on the post) keeps what the send needs to run
 * again: publish or schedule, the time, who approved it, the TikTok answers.
 * Whoever adds media to the post (`attachMedia`, the composer's draft save,
 * the composer's or the Media page's update) calls `releaseAwaitingMedia`,
 * which runs the same send with every check it always runs: the actor's
 * role, the account, the plan's window, the platform rules, TikTok, the
 * quota and daily cap, workspace approval. A refusal then is answered to
 * whoever added the image, with the reason.
 *
 * Only a post someone sent is ever held, and a hold is spent once: a draft
 * nobody sent stays a draft when its image arrives. Other clients are not
 * held (the routes only hold when the agent says the caller is ChatGPT).
 */

import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { composeUrl } from '@/lib/compose/compose-focus';
import { canInWorkspace } from '@/lib/workspace-access';
import { UPLOAD_TICKETS_COLLECTION } from '@/lib/media/upload-ticket';
import { queueUploadMissCheck } from '@/lib/media/upload-miss';
import { accountDispatchRefusal, postAccountId } from './account-guard';
import { dispatchRefusal } from './dispatch-guards';
import { isBeyondOwnerHorizon } from './schedule-horizon';
import { publishPostById, scheduleStoredPost, type SendOutcome, type SendRefusalKind } from './publish-post';
import { agentSendRefusal } from './send-refusal-payload';

type Json = Record<string, unknown>;

/**
 * How long past its planned time an approved post still publishes on its own
 * when its image arrives late (Iker, 2026-11-28).
 * The planned time is the scheduled time, or the moment of approval for a
 * publish-now (`plannedAt`). An image added later does not send the post,
 * which stays a draft until it is sent again. Never unlimited.
 */
export const AWAITING_MEDIA_APPROVAL_VALIDITY_MS = 24 * 60 * 60 * 1000;

/** The time the approved post was meant to go out: its scheduled time, else the approval. */
function plannedAt(hold: Pick<AwaitingMediaHold, 'action' | 'scheduledFor' | 'approvedAt'>): Date {
  return hold.action === 'schedule' && hold.scheduledFor ? hold.scheduledFor : hold.approvedAt;
}

/** The field on the post. */
export const AWAITING_MEDIA_FIELD = 'awaitingMedia';

/** Seconds of slack on a scheduled time: one that close or past is published now. */
const SCHEDULE_LEAD_MS = 60_000;

export interface AwaitingMediaHold {
  action: 'publish' | 'schedule';
  /** `schedule`: the time the person approved. */
  scheduledFor: Date | null;
  approvedAt: Date;
  validUntil: Date;
  /** Who sent it; the release runs as them. */
  actorId: string;
  client: 'chatgpt';
  /** A TikTok post's answers, as the send carried them. */
  tiktokSettings?: unknown;
  /** When the email for this hold was queued to be sent. */
  noticedAt?: Date;
}

/** What `releaseAwaitingMedia` did, as the answer to whoever added the image. */
export type AwaitingSendOutcome =
  | {
      postId: string;
      sent: true;
      status: 'publishing' | 'scheduled' | 'pending_approval';
      scheduledFor: string;
      message: string;
    }
  | {
      postId: string;
      sent: false;
      reason: 'approval_expired' | 'refused';
      message: string;
      /** `refused`: the send's own refusal (`{error, message, …}`). */
      refusal?: Json;
    };

function asDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (value instanceof Timestamp) return value.toDate();
  if (value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** The post's hold, read back from Firestore, or null. */
export function readAwaitingMedia(post: Json | null | undefined): AwaitingMediaHold | null {
  const raw = post?.[AWAITING_MEDIA_FIELD];
  if (!raw || typeof raw !== 'object') return null;
  const hold = raw as Json;
  const approvedAt = asDate(hold.approvedAt);
  const validUntil = asDate(hold.validUntil);
  if ((hold.action !== 'publish' && hold.action !== 'schedule') || !approvedAt || !validUntil) return null;
  if (typeof hold.actorId !== 'string' || !hold.actorId) return null;
  return {
    action: hold.action,
    scheduledFor: asDate(hold.scheduledFor),
    approvedAt,
    validUntil,
    actorId: hold.actorId,
    client: 'chatgpt',
    ...(hold.tiktokSettings !== undefined ? { tiktokSettings: hold.tiktokSettings } : {}),
    ...(asDate(hold.noticedAt) ? { noticedAt: asDate(hold.noticedAt)! } : {}),
  };
}

export function postHasMedia(post: Json): boolean {
  const content = (post.content ?? {}) as { mediaUrls?: unknown };
  return Array.isArray(content.mediaUrls) && content.mediaUrls.some((u) => typeof u === 'string' && u.length > 0);
}

function formatValidity(ms: number): string {
  const hours = Math.round(ms / 3_600_000);
  if (hours >= 48 && hours % 24 === 0) return `${hours / 24} days`;
  return hours === 1 ? '1 hour' : `${hours} hours`;
}

// ---------------------------------------------------------------------------
// Holding
// ---------------------------------------------------------------------------

export interface HoldInput {
  postId: string;
  post: Json;
  workspaceId: string;
  action: 'publish' | 'schedule';
  /** `schedule`: the approved time. */
  at?: Date;
  actorId: string;
  tiktokSettings?: unknown;
  now?: Date;
}

/**
 * How a held post on a platform that takes text alone goes out without its
 * image, when the user wants that (#3599). The hold itself never sends it
 * bare: a new draft with no upload is not held, and deleting the held one
 * keeps a late image from sending the post a second time. Not said for a
 * `media_required` hold, whose platform cannot post text alone.
 */
export const TEXT_ONLY_NOTE =
  'If the user wants it sent as text only instead, that is a new draft with the same text and no upload address ' +
  '(create_post), scheduled or published as usual: a draft with no upload is not held. Deleting this held draft ' +
  '(delete_post) keeps an image added later from sending it a second time.';

/**
 * The answer the agent relays for a held send: not sent, and why, with the
 * link that sends it. Facts, not orders (ChatGPT flags imperative tool output
 * as a "Suspicious Instruction"), as `CHATGPT_UPLOAD_NOTE` is.
 */
function holdBody(input: HoldInput, hold: AwaitingMediaHold, error: string, refusal: Json | null): Json {
  const mediaUrl = composeUrl(input.workspaceId, input.postId, 'media');
  const when =
    hold.action === 'schedule' && hold.scheduledFor
      ? `at its scheduled time (${hold.scheduledFor.toISOString()}), or right away if that time has passed`
      : 'right away';
  const message =
    `Not sent yet: this post has no image. The user's approval is kept, so it goes out ${when} as soon as the image ` +
    `is added to it, at mediaUrl (the post in Antwork with media open, from any browser or phone) or with add_media. ` +
    `The approval holds until ${formatValidity(AWAITING_MEDIA_APPROVAL_VALIDITY_MS)} after its planned time, until ${hold.validUntil.toISOString()}; ` +
    'an image added later leaves it a draft. Antwork also emails the user this link if no image arrives within about 20 minutes. ' +
    'Every check still runs when the image arrives, and a refusal then is answered with its reason.' +
    (error === 'awaiting_media' ? ` ${TEXT_ONLY_NOTE}` : '');
  return {
    ...(refusal ?? {}),
    error,
    postId: input.postId,
    ...(mediaUrl ? { mediaUrl } : {}),
    awaitingMedia: {
      status: 'waiting_for_media',
      action: hold.action,
      ...(hold.scheduledFor ? { scheduledFor: hold.scheduledFor.toISOString() } : {}),
      approvedAt: hold.approvedAt.toISOString(),
      validUntil: hold.validUntil.toISOString(),
      ...(mediaUrl ? { mediaUrl } : {}),
      message,
    },
    message,
  };
}

/**
 * Write the hold, and queue the one email that carries the link
 * (`media_upload_missed` with `awaiting_send`). A send asked again while held
 * renews the approval, and keeps `noticedAt` so the email is not sent twice.
 */
async function writeHold(input: HoldInput): Promise<AwaitingMediaHold> {
  const now = input.now ?? new Date();
  const earlier = readAwaitingMedia(input.post);
  const scheduledFor = input.action === 'schedule' && input.at ? input.at : null;
  // Counted from the planned time: a post approved days ahead is held until
  // 24 hours after its scheduled time, not after the approval.
  const planned = plannedAt({ action: input.action, scheduledFor, approvedAt: now });
  const hold: AwaitingMediaHold = {
    action: input.action,
    scheduledFor,
    approvedAt: now,
    validUntil: new Date(planned.getTime() + AWAITING_MEDIA_APPROVAL_VALIDITY_MS),
    actorId: input.actorId,
    client: 'chatgpt',
    ...(input.tiktokSettings !== undefined ? { tiktokSettings: input.tiktokSettings } : {}),
    ...(earlier?.noticedAt ? { noticedAt: earlier.noticedAt } : {}),
  };
  await getAdminDb()
    .collection('posts')
    .doc(input.postId)
    .update({ [AWAITING_MEDIA_FIELD]: hold, updatedAt: now });
  await captureServer(
    input.actorId,
    EVENTS.POST_AWAITING_MEDIA,
    {
      post_id: input.postId,
      workspace_id: input.workspaceId,
      platform: typeof input.post.platform === 'string' ? input.post.platform : null,
      send_action: hold.action,
      renewed: Boolean(earlier),
    },
    undefined,
    { surface: 'mcp' }
  );
  if (!earlier?.noticedAt) {
    await queueUploadMissCheck({ awaitingSend: true, userId: input.actorId, workspaceId: input.workspaceId, postIds: [input.postId] });
  }
  return hold;
}

function isMediaRequiredRefusal(refusal: SendRefusalKind): refusal is { kind: 'dispatch'; refusal: Json } {
  return refusal.kind === 'dispatch' && refusal.refusal.error === 'media_required';
}

/**
 * After a ChatGPT send was refused: hold it when the only thing wrong is the
 * missing media. Null for any other refusal, or a post that is not a draft.
 * The body is the refusal itself (still `media_required`) with
 * `awaitingMedia`.
 */
export async function holdOnRefusal(refusal: SendRefusalKind, input: HoldInput): Promise<Json | null> {
  if (!isMediaRequiredRefusal(refusal) || input.post.status !== 'draft') return null;
  const hold = await writeHold(input);
  return holdBody(input, hold, 'media_required', refusal.refusal);
}

/** An upload address minted for this post inside the validity window and never used. */
async function missedUpload(postId: string, post: Json, now: Date): Promise<boolean> {
  const since = now.getTime() - AWAITING_MEDIA_APPROVAL_VALIDITY_MS;
  const marked = asDate(post.mediaUploadMissedAt);
  if (marked && marked.getTime() >= since) return true;
  // Single-field `array-contains`, no composite index; the TTL policy deletes
  // old tickets, and the window bounds what is left.
  const snap = await getAdminDb().collection(UPLOAD_TICKETS_COLLECTION).where('post_ids', 'array-contains', postId).get();
  return snap.docs.some((doc) => {
    const t = doc.data() ?? {};
    const created = asDate(t.createdAt) ?? asDate(t.expireAt);
    return t.used !== true && !!created && created.getTime() >= since;
  });
}

/**
 * Before a ChatGPT send of a post with no media on a platform that takes text
 * alone: hold it when the AI's upload for this post never arrived, so it does
 * not go out without the image the person approved. Null otherwise (media on
 * it, no failed upload, another refusal the send will answer, not a draft).
 * Its body's code is `awaiting_media`.
 */
export async function holdBeforeSend(input: HoldInput): Promise<Json | null> {
  const { post, postId, workspaceId } = input;
  if (post.status !== 'draft' || postHasMedia(post)) return null;
  if (!(await missedUpload(postId, post, input.now ?? new Date()))) return null;
  // Anything else wrong with the post is said now, by the send itself.
  if (await dispatchRefusal(postId, post, workspaceId)) return null;
  const hold = await writeHold(input);
  return holdBody(input, hold, 'awaiting_media', null);
}

// ---------------------------------------------------------------------------
// Releasing
// ---------------------------------------------------------------------------

/**
 * Take the hold off the post, once: the one that clears it runs the send, so
 * two writers adding media at once never send the post twice. Null when there
 * is nothing to take (gone, already taken, no media yet, the hold renewed in
 * between).
 */
async function claimHold(postId: string, workspaceId: string): Promise<{ hold: AwaitingMediaHold; post: Json } | null> {
  const db = getAdminDb();
  const ref = db.collection('posts').doc(postId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const post = snap.exists ? ((snap.data() ?? {}) as Json) : null;
    const hold = readAwaitingMedia(post);
    if (!post || !hold) return null;
    if (post.workspaceId !== workspaceId || post.deletedAt || post.status !== 'draft') {
      // Sent another way, deleted or moved: the hold has nothing left to do.
      tx.update(ref, { [AWAITING_MEDIA_FIELD]: FieldValue.delete() });
      return null;
    }
    if (!postHasMedia(post)) return null;
    tx.update(ref, { [AWAITING_MEDIA_FIELD]: FieldValue.delete() });
    return { hold, post };
  });
}

function refusedOutcome(postId: string, refusal: Json): AwaitingSendOutcome {
  const reason = typeof refusal.message === 'string' ? refusal.message : String(refusal.error ?? 'refused');
  return {
    postId,
    sent: false,
    reason: 'refused',
    message: `The image is on the post, but it was not sent: ${reason} The post stays a draft.`,
    refusal,
  };
}

async function sendRefusalBody(refusal: SendRefusalKind, postId: string, workspaceId: string): Promise<Json> {
  const res = await agentSendRefusal(refusal, postId, 'This post is already published.', workspaceId);
  return (await res.json()) as Json;
}

async function runSend(postId: string, post: Json, hold: AwaitingMediaHold, workspaceId: string, now: Date): Promise<AwaitingSendOutcome> {
  if (!(await canInWorkspace(hold.actorId, workspaceId, 'send_post'))) {
    return refusedOutcome(postId, {
      error: 'not_a_member',
      message: 'The person who approved it can no longer send posts in this workspace.',
    });
  }
  const verb = hold.action === 'schedule' ? 'schedule' : 'publish';
  const account = await accountDispatchRefusal(workspaceId, postAccountId(post), hold.actorId, verb);
  if (account) return refusedOutcome(postId, account);

  const at = hold.scheduledFor;
  const schedule = hold.action === 'schedule' && at && at.getTime() > now.getTime() + SCHEDULE_LEAD_MS;
  if (schedule && (await isBeyondOwnerHorizon(at, post.ownerId as string | undefined, now))) {
    return refusedOutcome(postId, {
      error: 'schedule_too_far',
      message: `${at.toISOString()} is past how far ahead this plan can schedule.`,
    });
  }

  const send = {
    postId,
    post,
    workspaceId,
    tiktokSettings: hold.tiktokSettings,
    actorId: hold.actorId,
  };
  const outcome: SendOutcome = schedule
    ? await scheduleStoredPost({ ...send, surface: 'internal_schedule', at })
    : await publishPostById({ ...send, surface: 'internal_publish' });
  if (!outcome.ok) return refusedOutcome(postId, await sendRefusalBody(outcome.refusal, postId, workspaceId));

  const status = outcome.pendingApproval ? 'pending_approval' : schedule ? 'scheduled' : 'publishing';
  const message =
    status === 'pending_approval'
      ? 'The image is on the post and it was sent for approval: this workspace needs a person to approve it in Antwork before it goes out.'
      : status === 'scheduled'
        ? `The image is on the post and it is scheduled for ${outcome.at.toISOString()}, as approved.`
        : 'The image is on the post and it is publishing now, as approved.';
  return { postId, sent: true, status, scheduledFor: outcome.at.toISOString(), message };
}

/**
 * Media was just added to `postId`: send it if a held approval was waiting.
 * Null when there was nothing to do. Callers pass the post as they read it
 * before their write and call this only when it carried a hold, so a post
 * with none costs no read.
 */
export async function releaseAwaitingMedia(input: {
  postId: string;
  workspaceId: string;
  now?: Date;
}): Promise<AwaitingSendOutcome | null> {
  const now = input.now ?? new Date();
  const claimed = await claimHold(input.postId, input.workspaceId);
  if (!claimed) return null;
  const { hold, post } = claimed;
  const platform = typeof post.platform === 'string' ? post.platform : null;

  let outcome: AwaitingSendOutcome;
  if (now.getTime() > hold.validUntil.getTime()) {
    outcome = {
      postId: input.postId,
      sent: false,
      reason: 'approval_expired',
      message:
        `The image is on the post, but it was not sent: it was planned for ${plannedAt(hold).toISOString()}, and an approval ` +
        `waits for its image ${formatValidity(AWAITING_MEDIA_APPROVAL_VALIDITY_MS)} past that. The post stays a draft until it is sent again.`,
    };
  } else {
    outcome = await runSend(input.postId, post, hold, input.workspaceId, now);
  }

  await captureServer(
    hold.actorId,
    EVENTS.POST_AWAITING_MEDIA_RELEASED,
    {
      post_id: input.postId,
      workspace_id: input.workspaceId,
      platform,
      send_action: hold.action,
      sent: outcome.sent,
      outcome: outcome.sent ? outcome.status : outcome.reason,
      refusal_code: !outcome.sent && outcome.refusal ? (outcome.refusal.error ?? outcome.refusal.code ?? null) : null,
      waited_seconds: Math.round((now.getTime() - hold.approvedAt.getTime()) / 1000),
    },
    undefined,
    { surface: 'mcp' }
  );
  return outcome;
}
