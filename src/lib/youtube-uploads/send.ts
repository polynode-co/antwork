import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { EVENTS } from '@/lib/events';
import { log } from '@/lib/log';
import { googleQuotaKind, isPreflightRejection, isUploadOutcomeUnknown, isYouTubeUploadLimit, parsePlatformError, UploadOutcomeUnknown } from '@/lib/platforms/common/error-parser';
import { publishToYouTube, sessionLost, VideoRejected, type YouTubeUploadHooks } from '@/lib/platforms/youtube/publisher';
import { queryOffset, ResumableUploadError } from '@/lib/platforms/youtube/resumable-upload';
import { rememberPostDefaults } from '@/lib/platforms/post-defaults';
import { capTierFromUser, countRecentPublishes, dailyCapFor, WINDOW_MS } from '@/lib/posts/daily-cap';
import { failureKind } from '@/lib/posts/failure-kind';
import { nextPacificMidnight } from '@/lib/posts/our-side-failure';
import { returnYouTubeUploadSlot, takeYouTubeUploadSlot, workspaceHasPaidPlan } from '@/lib/posts/youtube-upload-allowance';
import { YOUTUBE_UPLOAD_LIMIT_HOLD_MS } from '@/lib/posts/youtube-upload-limit';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { constructPlatformUrl } from '@/lib/platforms/common/url-constructor';
import type { PlatformError, ScheduledPost, SocialAccount } from '@/types/database';
import { channelConnected, loadChannel } from './approver';
import { emailFailure } from './notify';
import { storageObjectPathFromDownloadUrl } from '@/lib/media/storage-origin';
import { queueSend } from './queue';
import { FROZEN_KEEP_MS } from './sweep';
import { youtubePageEnabled } from './switch';
import { readUpload, toDate, uploadsCollection } from './store';
import type { UploadAttempt, UploadProblem, YouTubeUpload } from './types';

/**
 * Sending one approved upload to YouTube, from its private copy.
 *
 * One worker at a time holds an upload (`attempt.heldUntil`). The address of
 * YouTube's upload session is stored before the first byte leaves, so a turn
 * that is cut off is carried on by the next one instead of started over: that
 * is what keeps a retry from making a second video.
 *
 * A daily limit (YouTube's, the channel's or Antwork's) is not a failure. The
 * approval stands and the upload moves to the next time it can go.
 */

/** Longer than a request can live (Cloud Run's 900 s), so a held upload is really being sent. */
export const HOLD_MS = 20 * 60 * 1000;

/** Turns an approval gets before the owner is asked. */
export const MAX_TURNS = 5;

/** After waiting this long for limits, stop moving it and say so. */
const MAX_WAIT_MS = 7 * 24 * 60 * 60 * 1000;

const PROGRESS_EVERY_MS = 3000;

export type SendOutcome =
  | 'sent'
  | 'failed'
  /** Moved to a later time by a daily limit. */
  | 'moved'
  /** Not this task's to send: gone, done, or its time was changed. */
  | 'skipped'
  /** Another worker has it. */
  | 'busy'
  /** Broke off; the queue should try again. */
  | 'again';

type Claimed = { upload: YouTubeUpload; attempt: UploadAttempt };

const uploadRef = (id: string) => uploadsCollection().doc(id);

async function claim(uploadId: string, at: number | null, now: Date): Promise<Claimed | 'skipped' | 'busy'> {
  const ref = uploadRef(uploadId);
  return getAdminDb().runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    if (!data) return 'skipped';
    const upload = readUpload(uploadId, data);
    if (upload.status !== 'scheduled' && upload.status !== 'uploading') return 'skipped';
    if (at !== null && upload.scheduledFor.getTime() !== at) return 'skipped';
    if (upload.scheduledFor.getTime() > now.getTime() + 60_000) return 'skipped';
    const last = upload.attempt;
    if (last?.heldUntil && last.heldUntil > now) return 'busy';
    const attempt: UploadAttempt = {
      token: `${now.getTime()}-${Math.random().toString(36).slice(2, 10)}`,
      count: (last?.count ?? 0) + 1,
      heldUntil: new Date(now.getTime() + HOLD_MS),
      session: last?.session ?? null,
      lastChunkSent: last?.lastChunkSent ?? false,
      ...(last?.replaced ? { replaced: true } : {}),
      ...(last?.checked ? { checked: true } : {}),
    };
    tx.update(ref, { status: 'uploading', attempt, sweepAt: attempt.heldUntil, updatedAt: now });
    return { upload, attempt };
  });
}

/** Write only while this worker still holds the upload. False when it was deleted or taken over. */
async function writeAs(uploadId: string, token: string, fields: Record<string, unknown>): Promise<boolean> {
  const ref = uploadRef(uploadId);
  return getAdminDb().runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    if ((data?.attempt as UploadAttempt | undefined)?.token !== token) return false;
    tx.update(ref, { ...fields, updatedAt: new Date() });
    return true;
  });
}

async function finish(claimed: Claimed, account: SocialAccount, videoId: string, publishedUrl: string): Promise<SendOutcome> {
  const { upload, attempt } = claimed;
  const now = new Date();
  const written = await writeAs(upload.id, attempt.token, {
    status: 'published',
    publishedAt: now,
    platformStatus: { youtube: { status: 'success', postId: videoId, publishedUrl } },
    attempt: null,
    progress: null,
    problem: null,
    sweepAt: new Date(now.getTime() + FROZEN_KEEP_MS),
  });
  if (!written) return 'skipped';
  await rememberPostDefaults(account.id, 'youtube', upload.platformMetadata[account.id] as Record<string, unknown>);
  await captureServer(upload.approval.by, EVENTS.YOUTUBE_UPLOAD_PUBLISHED, {
    upload_id: upload.id,
    workspace_id: upload.workspaceId,
    turns: attempt.count,
    moved: Boolean(upload.movedFrom),
  });
  return 'sent';
}

/** An end nobody can confirm keeps its session, so the next turn asks it before sending anything. */
function unsettled(attempt: UploadAttempt): UploadAttempt | null {
  return attempt.session && attempt.lastChunkSent ? { ...attempt, heldUntil: null } : null;
}

/** That session is over and made no video: the next turn starts clean. */
function dropSession(attempt: UploadAttempt): void {
  attempt.session = null;
  attempt.lastChunkSent = false;
  delete attempt.replaced;
  delete attempt.checked;
}

async function fail(claimed: Claimed, problem: UploadProblem, error: PlatformError): Promise<SendOutcome> {
  const { upload, attempt } = claimed;
  const written = await writeAs(upload.id, attempt.token, {
    status: 'failed',
    problem,
    platformStatus: { youtube: { ...error, failedAt: new Date() } },
    attempt: unsettled(attempt),
    progress: null,
    sweepAt: null,
  });
  if (!written) return 'skipped';
  log.warn('youtube upload failed', { event: 'youtube_upload_failed', problem, uploadId: upload.id, workspaceId: upload.workspaceId });
  await captureServer(upload.approval.by, EVENTS.YOUTUBE_UPLOAD_FAILED, { upload_id: upload.id, workspace_id: upload.workspaceId, problem });
  await emailFailure(upload.workspaceId, upload.id);
  return 'failed';
}

/** Keep the approval and go at `at` instead. */
async function moveTo(claimed: Claimed, at: Date): Promise<SendOutcome> {
  const { upload, attempt } = claimed;
  const asked = upload.movedFrom ?? upload.scheduledFor;
  const open = unsettled(attempt);
  if (at.getTime() - asked.getTime() > MAX_WAIT_MS) {
    return fail(claimed, 'limit', { status: 'failed', errorMessage: 'The daily limit was reached for a week running.', actionableAdvice: '' });
  }
  const written = await writeAs(upload.id, attempt.token, {
    status: 'scheduled',
    scheduledFor: at,
    movedFrom: asked,
    attempt: open && { ...open, count: 0 },
    progress: null,
    sweepAt: at,
  });
  if (!written) return 'skipped';
  await queueSend({ id: upload.id, scheduledFor: at });
  return 'moved';
}

/** When a channel over Antwork's own daily cap can upload again, or null when it may now. */
async function dailyCapFreeAt(upload: YouTubeUpload, now: Date): Promise<Date | null> {
  const owner = await getAdminDb().collection('users').doc(upload.ownerId).get();
  const cap = dailyCapFor('youtube', capTierFromUser(owner.data()));
  const since = now.getTime() - WINDOW_MS;
  const [posts, uploads] = await Promise.all([
    countRecentPublishes(upload.accountId, now.getTime()),
    uploadsCollection().where('accountId', '==', upload.accountId).where('status', '==', 'published').select('publishedAt').get(),
  ]);
  const recent = uploads.docs.map((doc) => toDate(doc.get('publishedAt'))?.getTime() ?? 0).filter((at) => at > since);
  if ((posts ?? 0) + recent.length < cap) return null;
  return new Date((recent.length ? Math.min(...recent) + WINDOW_MS : now.getTime() + 60 * 60 * 1000) + 60_000);
}

/** The cover's private copy, read from Storage: no public link opens it. */
const readCover: NonNullable<YouTubeUploadHooks['readCover']> = async (url) => {
  const path = storageObjectPathFromDownloadUrl(url);
  if (!path) throw new Error('the cover is not in storage');
  const file = getAdminStorage().bucket().file(path);
  const [[body], [metadata]] = await Promise.all([file.download(), file.getMetadata()]);
  return { ok: true, status: 200, body, headers: new Headers({ 'content-type': String(metadata.contentType ?? '') }) } as Awaited<
    ReturnType<NonNullable<YouTubeUploadHooks['readCover']>>
  >;
};

function hooksFor(claimed: Claimed): YouTubeUploadHooks {
  const { upload, attempt } = claimed;
  const startedAt = new Date();
  let shownAt = 0;
  return {
    session: attempt.session,
    lastChunkSent: attempt.lastChunkSent && !attempt.checked,
    readCover,
    onSession: async (url) => {
      attempt.session = url;
      attempt.lastChunkSent = false;
      delete attempt.checked;
      // Without the address stored, a cut-off turn could not be carried on: better not to start.
      if (!(await writeAs(upload.id, attempt.token, { attempt }))) throw new UploadTaken();
    },
    onLastChunk: async () => {
      if (attempt.lastChunkSent && !attempt.checked) return;
      attempt.lastChunkSent = true;
      // The owner's look at the channel was before this one: it says nothing about how it ends.
      delete attempt.checked;
      // Also the last look before the video exists: a deleted or taken-over upload stops here.
      if (!(await writeAs(upload.id, attempt.token, { attempt }))) throw new UploadTaken();
    },
    onProgress: (sent, total) => {
      const now = Date.now();
      if (now - shownAt < PROGRESS_EVERY_MS) return;
      shownAt = now;
      // error-reporting: log-only — the bar on the page misses one step.
      void writeAs(upload.id, attempt.token, { progress: { sent, total, startedAt } }).catch(() => undefined);
    },
  };
}

/** The upload was deleted, or another worker took it over, while this one was sending. */
class UploadTaken extends Error {}

/**
 * The text was approved again after a turn that broke off at its very end. If
 * that turn went through, the video is up and nothing is sent; if not, its
 * session is dropped and the new text starts clean. The same when YouTube took
 * the file and rejected the video.
 */
async function settleReplaced(claimed: Claimed, account: SocialAccount): Promise<SendOutcome | null> {
  const { upload, attempt } = claimed;
  if (!attempt.replaced || !attempt.session) return null;
  const [metadata] = await getAdminStorage().bucket().file(upload.frozen?.videoPath ?? '').getMetadata();
  const size = Number(metadata.size ?? 0);
  const state = await queryOffset(attempt.session, size)
    // error-reporting: log-only — a session YouTube forgot is started over or asked about; the rest is thrown on.
    .catch((error: unknown) => {
      if (!sessionLost(error)) throw error;
      if (!attempt.checked) throw new UploadOutcomeUnknown();
      return { done: false as const, offset: 0 };
    });
  if (state.done) {
    const video = JSON.parse(state.body) as { id?: unknown; status?: { uploadStatus?: string } };
    if (video.status?.uploadStatus !== 'rejected') {
      const id = String(video.id ?? '');
      return finish(claimed, account, id, constructPlatformUrl('youtube', id, account) ?? '');
    }
  } else if (state.offset >= size && !attempt.checked) {
    throw new Error('YouTube has the whole video and is still finishing it.');
  }
  dropSession(attempt);
  return null;
}

/** Send one upload. `at` is the time its task was made for; null for the sweep, which reads the current one. */
export async function sendUpload(uploadId: string, at: number | null, now = new Date()): Promise<SendOutcome> {
  // Switched off, nothing goes up. The approval stays, and the sweep comes back to it.
  if (!youtubePageEnabled()) return 'skipped';
  const claimed = await claim(uploadId, at, now);
  if (typeof claimed === 'string') return claimed;
  const { upload, attempt } = claimed;

  // A turn that ends lets go or stops here itself, so one past the last means the worker died in each.
  if (attempt.count > MAX_TURNS) {
    const message = 'The upload stopped part-way every time.';
    await reportServerError(new Error(message), 'youtube_uploads.worker_died', { turns: MAX_TURNS });
    return fail(claimed, unsettled(attempt) ? 'check' : 'retry', { status: 'failed', errorMessage: message, actionableAdvice: '' });
  }

  const channel = await loadChannel(upload.workspaceId, upload.accountId);
  if (!channel || !channelConnected(channel)) {
    return fail(claimed, 'reconnect', { status: 'failed', errorMessage: 'The channel is not connected.', actionableAdvice: '' });
  }
  const account = { ...channel, id: upload.accountId, expiresAt: toDate(channel.expiresAt) ?? undefined } as unknown as SocialAccount;

  // Carrying on an upload YouTube already counted takes no new place in the day.
  let slotDay: string | null = null;
  if (!attempt.session) {
    const freeAt = await dailyCapFreeAt(upload, now);
    if (freeAt) return moveTo(claimed, freeAt);
    const paid = (await workspaceHasPaidPlan(getAdminDb(), upload.workspaceId, upload.ownerId)) ?? true;
    const slot = await takeYouTubeUploadSlot(getAdminDb(), paid, now);
    if (!slot.send) return moveTo(claimed, slot.retryAfter);
    slotDay = slot.day;
  }

  try {
    const settled = await settleReplaced(claimed, account);
    if (settled) return settled;
    const result = await publishToYouTube(account, upload as unknown as ScheduledPost, hooksFor(claimed));
    if (!result?.postId) throw new Error('YouTube returned no video id.');
    return await finish(claimed, account, result.postId, result.publishedUrl ?? '');
  } catch (error) {
    // error-reporting: log-only — `handleFailure` sorts it, and reports what nobody can act on.
    if (error instanceof UploadTaken) return 'skipped';
    if (isPreflightRejection(error)) await returnYouTubeUploadSlot(getAdminDb(), slotDay);
    return handleFailure(claimed, error, now);
  }
}

async function handleFailure(claimed: Claimed, error: unknown, now: Date): Promise<SendOutcome> {
  const { attempt, upload } = claimed;
  const parsed = parsePlatformError(error, 'youtube');
  const failure: PlatformError = {
    status: 'failed',
    errorMessage: parsed.errorMessage,
    actionableAdvice: parsed.actionableAdvice,
    ...(parsed.statusCode !== undefined ? { statusCode: parsed.statusCode } : {}),
  };
  // Refused outright, there is no video. Refused a question about one that may be up, nobody knows.
  if (error instanceof VideoRejected || (error instanceof ResumableUploadError && error.refusedBytes)) dropSession(attempt);
  if (isUploadOutcomeUnknown(error) || (unsettled(attempt) && sessionLost(error))) return fail(claimed, 'check', failure);

  const message = error instanceof Error ? error.message : String(error);
  if (isYouTubeUploadLimit(message)) return moveTo(claimed, new Date(now.getTime() + YOUTUBE_UPLOAD_LIMIT_HOLD_MS));
  const quota = googleQuotaKind(message);
  if (quota === 'daily') return moveTo(claimed, nextPacificMidnight(now));

  const kind = failureKind('youtube', parsed);
  if (kind === 'reconnect') return fail(claimed, 'reconnect', failure);
  const status = parsed.statusCode;
  const refused = isPreflightRejection(error) || (quota === null && status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429);
  if (refused) return fail(claimed, 'edit', failure);

  if (attempt.count >= MAX_TURNS) {
    // Nothing to do in the owner's hands caused this, so it is also ours to look at.
    await reportServerError(error, 'youtube_uploads.send', { turns: attempt.count });
    return fail(claimed, unsettled(attempt) ? 'check' : 'retry', failure);
  }
  // Let go, keeping the session: the next turn carries on from it.
  const kept = await writeAs(upload.id, attempt.token, { attempt: { ...attempt, heldUntil: null }, sweepAt: new Date(now.getTime() + 5 * 60 * 1000) });
  return kept ? 'again' : 'skipped';
}
