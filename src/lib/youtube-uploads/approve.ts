import { getAdminDb } from '@/lib/firebase-admin';
import { EVENTS, type EventName } from '@/lib/events';
import { isBeyondOwnerHorizon } from '@/lib/posts/schedule-horizon';
import { captureServer } from '@/lib/server-analytics';
import type { YouTubePostConfig } from '@/lib/platforms/youtube/config';
import { configFor } from './answers';
import { channelConnected, loadChannel, mayApprove, type ReviewWorkspace } from './approver';
import { deleteFrozen, freezeCover, freezeVideo, frozenUrl, isWorkspaceFile, SourceFileGone, storagePathOf } from './freeze';
import { loadSources, POST_FIELDS, postHoldsFile, readSourcePost, type VideoSource } from './sources';
import { cancelSend, queueSend } from './queue';
import { fileIdOf, readUpload, stateCollection, uploadsCollection, type FileState } from './store';
import type { UploadAnswers, UploadAttempt, YouTubeUpload } from './types';

/**
 * Approving one video, and changing one already approved. Only a person signed
 * in to the web app gets here (`/api/workspace/[id]/youtube/...`): there is no
 * call for an AI client, an API key, Slack or a client link.
 *
 * The file is taken first, in one transaction with the upload that takes it
 * (`youtube_queue_state/{fileId}.upload`), then copied, then sent to the
 * queue. A second tap, a second reviewer or an old post for the same file all
 * meet that record, so one file goes up once.
 */

type Json = Record<string, unknown>;

/** A copy inside Storage takes seconds. Past this, the request that was making it died. */
export const PREPARING_TTL_MS = 10 * 60 * 1000;

export type ApproveRefusal =
  /** Only the owner and whoever connected the channel. */
  | { code: 'not_allowed' }
  /** The text or the time changed since the page showed it. */
  | { code: 'changed'; source: VideoSource }
  /** The file or the last post carrying it was deleted, or the file is gone from storage. */
  | { code: 'gone' }
  | { code: 'already_approved'; upload: YouTubeUpload }
  /** A YouTube post already sends or sent this file. */
  | { code: 'already_on_youtube' }
  | { code: 'channel_not_connected' }
  | { code: 'time_passed' }
  | { code: 'too_far' }
  | { code: 'bad_cover' }
  /** It is going up, or up already. */
  | { code: 'too_late' };

export type ApproveResult = { ok: true; upload: YouTubeUpload } | ({ ok: false } & ApproveRefusal);

const no = (refusal: ApproveRefusal): ApproveResult => ({ ok: false, ...refusal });

export interface Approver {
  uid: string;
  name: string | null;
}

/** The checks every approval shares: the person, the channel and the time. */
async function checkSend(
  person: Approver,
  workspace: ReviewWorkspace,
  accountId: string,
  at: string | null,
): Promise<{ ok: true; when: Date } | { ok: false; refusal: ApproveRefusal }> {
  const channel = await loadChannel(workspace.id, accountId);
  if (!channel) return { ok: false, refusal: { code: 'channel_not_connected' } };
  if (!mayApprove(person.uid, workspace, channel)) return { ok: false, refusal: { code: 'not_allowed' } };
  if (!channelConnected(channel)) return { ok: false, refusal: { code: 'channel_not_connected' } };
  const now = new Date();
  if (at === null) return { ok: true, when: now };
  const when = new Date(at);
  if (when.getTime() < now.getTime() - 60_000) return { ok: false, refusal: { code: 'time_passed' } };
  if (await isBeyondOwnerHorizon(when, workspace.ownerId)) return { ok: false, refusal: { code: 'too_far' } };
  return { ok: true, when };
}

/** The cover's storage path, `null` for none, or `false` when it is not one of the workspace's files. */
function coverPathOf(workspaceId: string, url: string | null | undefined): string | null | false {
  if (!url) return null;
  const path = storagePathOf(url);
  return path && isWorkspaceFile(workspaceId, path) ? path : false;
}

function metadataFor(answers: UploadAnswers, carried: YouTubePostConfig | undefined, coverPath: string | null): YouTubeUpload['platformMetadata'] {
  return { [answers.accountId]: { ...configFor(answers, carried), ...(coverPath ? { thumbnailUrl: frozenUrl(coverPath) } : {}) } };
}

async function capture(event: EventName, person: Approver, upload: YouTubeUpload, extra: Json = {}): Promise<void> {
  await captureServer(person.uid, event, { upload_id: upload.id, workspace_id: upload.workspaceId, ...extra });
}

export interface ApproveInput {
  person: Approver;
  workspace: ReviewWorkspace;
  fileId: string;
  /** `VideoSource.version` as the page showed it. */
  version: string;
  answers: UploadAnswers;
}

/** The owner's yes to one video. */
export async function approveVideo(input: ApproveInput): Promise<ApproveResult> {
  const { person, workspace, fileId, version, answers } = input;
  const checked = await checkSend(person, workspace, answers.accountId, answers.at);
  if (!checked.ok) return no(checked.refusal);

  const state = stateCollection().doc(fileId);
  const source = (await loadSources(workspace.id)).find((s) => s.fileId === fileId);
  // A second tap may arrive after the file left the library: what was approved still answers.
  if (!source) return (await approvedAnswer(workspace.id, fileId)) ?? no({ code: 'gone' });
  if (source.version !== version) return (await approvedAnswer(workspace.id, fileId)) ?? no({ code: 'changed', source });

  const videoPath = storagePathOf(source.url);
  if (!videoPath) return no({ code: 'gone' });
  const coverPath = coverPathOf(workspace.id, answers.thumbnailUrl);
  if (coverPath === false) return no({ code: 'bad_cover' });

  const db = getAdminDb();
  const ref = uploadsCollection().doc();
  const now = new Date();
  const taken = await db.runTransaction(async (tx) => {
    const current = (await tx.get(state)).data() as FileState | undefined;
    const holder = current?.upload ? uploadsCollection().doc(current.upload.id) : null;
    const held = holder ? (await tx.get(holder)).data() : undefined;
    if (holder && held) {
      const upload = readUpload(holder.id, held);
      const dead = upload.status === 'preparing' && now.getTime() - upload.createdAt.getTime() > PREPARING_TTL_MS;
      if (!dead) return { ok: false as const, refusal: { code: 'already_approved' as const, upload } };
    }
    // Read inside the transaction: a post for this file scheduled at the same
    // moment is either seen here, or sent after this and stopped by `heldByUpload`.
    const posts = await tx.get(
      db.collection('posts').where('workspaceId', '==', workspace.id).where('platform', '==', 'youtube').select(...POST_FIELDS),
    );
    const sentAlready = posts.docs.some((doc) => {
      const post = readSourcePost(doc.id, doc.data());
      return post !== null && postHoldsFile(post) && post.mediaUrls.some((url) => fileIdOf(workspace.id, url) === fileId);
    });
    if (sentAlready || current?.mark === 'already_on_youtube') return { ok: false as const, refusal: { code: 'already_on_youtube' as const } };

    if (holder && held) tx.update(holder, { status: 'canceled', sweepAt: now, updatedAt: now });
    const upload: Omit<YouTubeUpload, 'id'> = {
      workspaceId: workspace.id,
      ownerId: workspace.ownerId,
      accountId: answers.accountId,
      platform: 'youtube',
      status: 'preparing',
      fileId,
      fileName: source.fileName,
      sourceUrl: source.url,
      durationSeconds: source.durationSeconds,
      content: { text: answers.description, mediaUrls: [] },
      platformMetadata: { [answers.accountId]: {} },
      approval: { by: person.uid, byName: person.name, at: now, version },
      frozen: null,
      scheduledFor: checked.when,
      movedFrom: null,
      // The sweep clears it away if this request dies before the copy is made.
      sweepAt: new Date(now.getTime() + PREPARING_TTL_MS),
      createdAt: now,
      updatedAt: now,
    };
    tx.set(ref, upload);
    tx.set(state, {
      ...(current ?? {}),
      workspaceId: workspace.id,
      mark: null,
      upload: { id: ref.id, accountId: answers.accountId },
      updatedAt: now,
    });
    return { ok: true as const, carried: source.draftConfig ?? undefined };
  });
  if (!taken.ok) return no(taken.refusal);

  try {
    const video = await freezeVideo(workspace.id, ref.id, videoPath);
    const cover = coverPath ? await freezeCover(workspace.id, ref.id, coverPath) : null;
    const ready = await db.runTransaction(async (tx) => {
      const current = (await tx.get(ref)).data();
      if (current?.status !== 'preparing') return false;
      tx.update(ref, {
        status: 'scheduled',
        frozen: { videoPath: video, coverPath: cover },
        content: { text: answers.description, mediaUrls: [frozenUrl(video)] },
        platformMetadata: metadataFor(answers, taken.carried, cover),
        sweepAt: checked.when,
        updatedAt: new Date(),
      });
      return true;
    });
    // Cleared away meanwhile (the channel's data was deleted): nothing may stay behind.
    if (!ready) {
      await deleteFrozen(workspace.id, ref.id);
      return no({ code: 'gone' });
    }
  } catch (error) {
    await releaseUpload(ref.id, ['preparing']);
    if (error instanceof SourceFileGone) return no({ code: 'gone' });
    throw error;
  }

  const upload = readUpload(ref.id, (await ref.get()).data() ?? {});
  await queueSend(upload);
  await capture(EVENTS.YOUTUBE_UPLOAD_APPROVED, person, upload, { now: answers.at === null, edited: false });
  return { ok: true, upload };
}

/** The answer to a repeated approval: the upload that already holds the file. */
async function approvedAnswer(workspaceId: string, fileId: string): Promise<ApproveResult | null> {
  const held = ((await stateCollection().doc(fileId).get()).data() as FileState | undefined)?.upload;
  if (!held) return null;
  const data = (await uploadsCollection().doc(held.id).get()).data();
  return data && data.workspaceId === workspaceId ? no({ code: 'already_approved', upload: readUpload(held.id, data) }) : null;
}

/** Statuses the owner can still change or cancel. */
const CHANGEABLE = new Set(['scheduled', 'failed']);

/**
 * What a new turn keeps of a failed one. An upload that broke off before its
 * last chunk published nothing and starts over. One that broke off after it
 * may be on YouTube already, so its session is asked first.
 */
function carriedAttempt(current: YouTubeUpload, replaced: boolean): UploadAttempt | null {
  const { attempt } = current;
  if (!attempt?.session || !attempt.lastChunkSent) return null;
  return {
    ...attempt,
    count: 0,
    heldUntil: null,
    replaced: replaced || attempt.replaced === true,
    checked: current.problem === 'check' || attempt.checked === true,
  };
}

/**
 * New text, channel or settings for an approved video: a new approval of the
 * same private copy. Also how a failed one is sent again.
 */
export async function approveAgain(input: {
  person: Approver;
  workspace: ReviewWorkspace;
  upload: YouTubeUpload;
  answers: UploadAnswers;
  /** Keep the cover already copied when the page did not change it. */
  keepCover: boolean;
}): Promise<ApproveResult> {
  const { person, workspace, upload, answers, keepCover } = input;
  if (!mayApprove(person.uid, workspace, (await loadChannel(workspace.id, upload.accountId)) ?? undefined)) return no({ code: 'not_allowed' });
  const checked = await checkSend(person, workspace, answers.accountId, answers.at);
  if (!checked.ok) return no(checked.refusal);
  const cover = coverPathOf(workspace.id, answers.thumbnailUrl);
  if (cover === false) return no({ code: 'bad_cover' });
  let coverPath = keepCover ? (upload.frozen?.coverPath ?? null) : null;
  if (cover) {
    try {
      coverPath = await freezeCover(workspace.id, upload.id, cover);
    } catch (error) {
      if (error instanceof SourceFileGone) return no({ code: 'bad_cover' });
      throw error;
    }
  }

  const now = new Date();
  const changed = await change(upload.id, (tx, ref, current) => {
    tx.update(ref, {
      status: 'scheduled',
      accountId: answers.accountId,
      content: { ...current.content, text: answers.description },
      platformMetadata: metadataFor(answers, current.platformMetadata[current.accountId], coverPath),
      approval: { by: person.uid, byName: person.name, at: now, version: current.approval.version },
      'frozen.coverPath': coverPath,
      scheduledFor: checked.when,
      movedFrom: null,
      sweepAt: checked.when,
      platformStatus: {},
      problem: null,
      failureEmailAt: null,
      attempt: carriedAttempt(current, true),
      updatedAt: now,
    });
    tx.update(stateCollection().doc(current.fileId), { upload: { id: upload.id, accountId: answers.accountId }, updatedAt: now });
  });
  if (!changed) return no({ code: 'too_late' });
  await queueSend(changed);
  await capture(EVENTS.YOUTUBE_UPLOAD_APPROVED, person, changed, { now: answers.at === null, edited: true });
  return { ok: true, upload: changed };
}

/** A new time only: what was approved stays approved, and only an approver may move it. `null` sends it now. */
export async function moveUpload(input: {
  person: Approver;
  workspace: ReviewWorkspace;
  upload: YouTubeUpload;
  at: string | null;
}): Promise<ApproveResult> {
  const { person, workspace, upload, at } = input;
  const checked = await checkSend(person, workspace, upload.accountId, at);
  if (!checked.ok) return no(checked.refusal);
  const changed = await change(upload.id, (tx, ref, current) => {
    tx.update(ref, {
      status: 'scheduled',
      scheduledFor: checked.when,
      movedFrom: null,
      sweepAt: checked.when,
      platformStatus: {},
      problem: null,
      failureEmailAt: null,
      attempt: carriedAttempt(current, false),
      updatedAt: new Date(),
    });
  });
  if (!changed) return no({ code: 'too_late' });
  await queueSend(changed);
  return { ok: true, upload: changed };
}

/** Change an upload no worker has started. Null when it is too late. */
async function change(
  uploadId: string,
  write: (tx: FirebaseFirestore.Transaction, ref: FirebaseFirestore.DocumentReference, current: YouTubeUpload) => void,
): Promise<YouTubeUpload | null> {
  const ref = uploadsCollection().doc(uploadId);
  const before = await getAdminDb().runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    if (!data || !CHANGEABLE.has(String(data.status))) return null;
    write(tx, ref, readUpload(uploadId, data));
    return { taskName: data.cloudTaskName };
  });
  if (!before) return null;
  await cancelSend(before.taskName);
  return readUpload(uploadId, (await ref.get()).data() ?? {});
}

/** Take an approval back: Undo, or Cancel on a scheduled or failed video. The video returns to Ready. */
export async function cancelUpload(person: Approver, workspace: ReviewWorkspace, upload: YouTubeUpload): Promise<{ ok: true } | ({ ok: false } & ApproveRefusal)> {
  const channel = await loadChannel(workspace.id, upload.accountId);
  if (!mayApprove(person.uid, workspace, channel ?? undefined)) return { ok: false, code: 'not_allowed' };
  if (!(await releaseUpload(upload.id, ['scheduled', 'failed']))) return { ok: false, code: 'too_late' };
  await capture(EVENTS.YOUTUBE_UPLOAD_CANCELED, person, upload);
  return { ok: true };
}

/**
 * Let an upload's file go and delete the upload with its copy. False when its
 * status is no longer one of `from`. Marked first and deleted last: if the
 * copy cannot be deleted now, the sweep finds the mark and finishes it.
 * `mark` is the owner's answer about the file, written in the same step.
 */
export async function releaseUpload(uploadId: string, from: YouTubeUpload['status'][], mark: FileState['mark'] = null): Promise<boolean> {
  const ref = uploadsCollection().doc(uploadId);
  const released = await getAdminDb().runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    if (!data || !from.includes(data.status)) return null;
    const state = stateCollection().doc(String(data.fileId));
    const holder = ((await tx.get(state)).data() as FileState | undefined)?.upload;
    tx.update(ref, { status: 'canceled', sweepAt: new Date(), updatedAt: new Date() });
    if (holder?.id === uploadId) tx.update(state, { upload: null, ...(mark ? { mark } : {}), updatedAt: new Date() });
    return { workspaceId: String(data.workspaceId), taskName: data.cloudTaskName };
  });
  if (!released) return false;
  await cancelSend(released.taskName);
  await deleteFrozen(released.workspaceId, uploadId);
  await ref.delete();
  return true;
}
