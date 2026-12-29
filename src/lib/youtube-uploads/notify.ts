import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { renderYouTubeFailure, renderYouTubeReminder, renderYouTubeSummary, type RenderedEmail } from '@/lib/emails/youtube-page';
import { EVENTS } from '@/lib/events';
import { isValidTimeZone, zonedParts } from '@/lib/posts/posting-settings';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EmailService } from '@/services/email-service';
import { channelConnected, loadChannel, type ReviewWorkspace } from './approver';
import { reviewChannels, reviewList } from './list';
import { fileIdOf, readUpload, remindersCollection, toDate, uploadsCollection } from './store';
import { youtubePageEnabled } from './switch';
import type { YouTubeUpload } from './types';
import { uploadView } from './view';

/**
 * When the YouTube page writes to the workspace's owner.
 *
 * - Reminder: videos wait for a review. An hour after the last new one, or
 *   sooner when one of them is planned within three hours. At most one a day,
 *   and not when the owner opened the list after the last video came in.
 * - Failure: at once, when the owner has to do something. One email per cause.
 * - Summary: what went up, once a day in the evening.
 *
 * The owner can turn the reminder and the summary off. A failure always goes.
 * All of them wait for the page to be switched on.
 */

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
export const QUIET_AFTER_LAST_MS = HOUR;
export const SOON_MS = 3 * HOUR;
/** The hour, on the workspace's clock, from which the day's summary goes. */
export const SUMMARY_HOUR = 20;
/** Videos older than this no longer start a reminder. */
const NEW_FOR_MS = 2 * DAY;

type Json = Record<string, unknown>;

interface Reminders {
  openedAt: Date | null;
  remindedAt: Date | null;
  summaryAt: Date | null;
  off: boolean;
}

function readReminders(data: Json | undefined): Reminders {
  return {
    openedAt: toDate(data?.openedAt),
    remindedAt: toDate(data?.remindedAt),
    summaryAt: toDate(data?.summaryAt),
    off: data?.off === true,
  };
}

/** The owner has the list in front of them. Answers whether their emails are on; null for anyone else. */
export async function noteOwnerLooked(uid: string, workspace: ReviewWorkspace): Promise<{ on: boolean } | null> {
  if (uid !== workspace.ownerId) return null;
  const ref = remindersCollection().doc(workspace.id);
  await ref.set({ workspaceId: workspace.id, openedAt: new Date() }, { merge: true });
  return { on: !readReminders((await ref.get()).data()).off };
}

export async function setReminders(uid: string, workspace: ReviewWorkspace, on: boolean): Promise<boolean> {
  if (uid !== workspace.ownerId) return false;
  await remindersCollection().doc(workspace.id).set({ workspaceId: workspace.id, off: !on }, { merge: true });
  return true;
}

interface Owner {
  workspace: ReviewWorkspace;
  email: string;
  name: string | null;
  locale: 'en' | 'es';
  timeZone: string;
  workspaceName: string;
}

async function loadOwner(workspaceId: string): Promise<Owner | null> {
  const db = getAdminDb();
  const data = (await db.collection('workspaces').doc(workspaceId).get()).data() as Json | undefined;
  const ownerId = typeof data?.ownerId === 'string' ? data.ownerId : '';
  if (!data || !ownerId || data.isActive === false) return null;
  const [user, profile] = await Promise.all([getAdminAuth().getUser(ownerId), db.collection('users').doc(ownerId).get()]);
  if (!user.email) return null;
  const person = (profile.data() ?? {}) as Json;
  const name = typeof person.displayName === 'string' ? person.displayName : (user.displayName ?? '');
  const zone = (data.settings as { defaultPostingSchedule?: { timezone?: unknown } } | undefined)?.defaultPostingSchedule?.timezone ?? person.timeZone;
  return {
    workspace: { id: workspaceId, ownerId, data, decides: true },
    email: user.email,
    name: name.trim().split(/\s+/)[0] || null,
    locale: person.preferredLocale === 'es' ? 'es' : 'en',
    timeZone: typeof zone === 'string' && isValidTimeZone(zone) ? zone : 'UTC',
    workspaceName: typeof data.name === 'string' && data.name ? data.name : 'Antwork',
  };
}

function pageUrl(owner: Pick<Owner, 'workspace' | 'locale'>, query = ''): string {
  const base = (process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
  return `${base}${owner.locale === 'es' ? '/es' : ''}/workspace/${owner.workspace.id}/youtube${query}`;
}

const common = (owner: Owner) => ({ locale: owner.locale, timeZone: owner.timeZone, name: owner.name, workspaceName: owner.workspaceName });

async function deliver(owner: Owner, kind: 'reminder' | 'failure' | 'summary', email: RenderedEmail, videos: number): Promise<void> {
  await EmailService.sendYouTubePageEmail(owner.email, email);
  await captureServer(owner.workspace.ownerId, EVENTS.YOUTUBE_PAGE_EMAIL_SENT, { workspace_id: owner.workspace.id, kind, videos });
}

/** Take the day's turn for one email, so two runs never both send it. Answers how to give it back. */
async function takeTurn(workspaceId: string, field: 'remindedAt' | 'summaryAt', now: Date, free: (state: Reminders) => boolean): Promise<(() => Promise<void>) | null> {
  const ref = remindersCollection().doc(workspaceId);
  const before = await getAdminDb().runTransaction(async (tx) => {
    const state = readReminders((await tx.get(ref)).data());
    if (state.off || !free(state)) return null;
    tx.set(ref, { workspaceId, [field]: now }, { merge: true });
    return state;
  });
  return before ? async () => void (await ref.set({ [field]: before[field] }, { merge: true })) : null;
}

/** Remind one workspace's owner of `added` (file id and time saved), when it is time to. */
async function remind(workspaceId: string, added: { fileId: string; at: Date }[], now: Date): Promise<boolean> {
  const free = (state: Reminders) => !state.remindedAt || now.getTime() - state.remindedAt.getTime() >= DAY;
  const state = readReminders((await remindersCollection().doc(workspaceId).get()).data());
  if (state.off || !free(state)) return false;
  const seen = Math.max(state.openedAt?.getTime() ?? 0, state.remindedAt?.getTime() ?? 0);
  const unseen = added.filter((v) => v.at.getTime() > seen);
  if (!unseen.length) return false;

  const owner = await loadOwner(workspaceId);
  if (!owner || !(await reviewChannels(owner.workspace.ownerId, owner.workspace)).some((c) => c.connected)) return false;
  const list = await reviewList(workspaceId, { limit: Number.MAX_SAFE_INTEGER });
  const ids = new Set(unseen.map((v) => v.fileId));
  const waiting = list.videos.filter((v) => ids.has(v.fileId));
  if (!waiting.length) return false;
  const quiet = now.getTime() - Math.max(...unseen.map((v) => v.at.getTime())) >= QUIET_AFTER_LAST_MS;
  const soon = waiting.some((v) => {
    const left = v.suggestedAt ? Date.parse(v.suggestedAt) - now.getTime() : -1;
    return left > 0 && left < SOON_MS;
  });
  if (!quiet && !soon) return false;

  const giveBack = await takeTurn(workspaceId, 'remindedAt', now, free);
  if (!giveBack) return false;
  try {
    const email = renderYouTubeReminder({ ...common(owner), pageUrl: pageUrl(owner), offUrl: pageUrl(owner, '?reminders=off'), total: list.total, videos: list.videos }, now.getTime());
    await deliver(owner, 'reminder', email, list.total);
    return true;
  } catch (error) {
    await giveBack();
    throw error;
  }
}

/** One a day, from the evening of the workspace's own day. */
async function summarize(workspaceId: string, uploads: YouTubeUpload[], now: Date): Promise<boolean> {
  const owner = await loadOwner(workspaceId);
  if (!owner) return false;
  const day = (at: Date) => {
    const p = zonedParts(at.getTime(), owner.timeZone);
    return `${p.year}-${p.month}-${p.day}`;
  };
  if (zonedParts(now.getTime(), owner.timeZone).hour < SUMMARY_HOUR) return false;
  const videos = uploads.map(uploadView).filter((v) => v.url && v.publishedAt);
  if (!videos.length) return false;
  const giveBack = await takeTurn(workspaceId, 'summaryAt', now, (state) => !state.summaryAt || day(state.summaryAt) !== day(now));
  if (!giveBack) return false;
  try {
    const email = renderYouTubeSummary({
      ...common(owner),
      pageUrl: pageUrl(owner),
      offUrl: pageUrl(owner, '?reminders=off'),
      videos: videos.map((v) => ({ title: v.title, fileName: v.fileName, url: v.url as string, publishedAt: v.publishedAt as string })),
    });
    await deliver(owner, 'summary', email, videos.length);
  } catch (error) {
    await giveBack();
    throw error;
  }
  await Promise.all(videos.map((v) => uploadsCollection().doc(v.id).update({ summaryAt: now })));
  return true;
}

/** Reminders and summaries that are due, and failure emails that did not go at once. Rides on `cron/connect-sweep`, every 15 minutes. */
export async function sweepYouTubeEmails(now = new Date()): Promise<{ sent: number; failed: number }> {
  if (!youtubePageEnabled()) return { sent: 0, failed: 0 };
  const since = new Date(now.getTime() - NEW_FOR_MS);
  const db = getAdminDb();
  const [media, published, broken] = await Promise.all([
    db.collection('media').where('uploadedAt', '>', since).select('workspaceId', 'type', 'url', 'uploadedAt').get(),
    uploadsCollection().where('publishedAt', '>', since).get(),
    uploadsCollection().where('status', '==', 'failed').get(),
  ]);
  const added = new Map<string, { fileId: string; at: Date }[]>();
  for (const doc of media.docs) {
    const { workspaceId, type, url, uploadedAt } = doc.data();
    const at = toDate(uploadedAt);
    if (type !== 'video' || typeof workspaceId !== 'string' || typeof url !== 'string' || !at) continue;
    added.set(workspaceId, [...(added.get(workspaceId) ?? []), { fileId: fileIdOf(workspaceId, url), at }]);
  }
  const wentUp = new Map<string, YouTubeUpload[]>();
  for (const doc of published.docs) {
    const upload = readUpload(doc.id, doc.data());
    if (upload.status === 'published' && !upload.summaryAt) wentUp.set(upload.workspaceId, [...(wentUp.get(upload.workspaceId) ?? []), upload]);
  }

  // A worker that died right after writing the failure, or an email that was refused.
  const untold = broken.docs.map((doc) => readUpload(doc.id, doc.data())).filter((u) => !u.failureEmailAt && u.updatedAt > since);

  let sent = 0;
  let failed = 0;
  let firstError: unknown;
  const jobs = [
    ...untold.map((u) => () => emailFailure(u.workspaceId, u.id)),
    ...[...added].map(([id, videos]) => () => remind(id, videos, now)),
    ...[...wentUp].map(([id, uploads]) => () => summarize(id, uploads, now)),
  ];
  for (const job of jobs) {
    try {
      if (await job()) sent += 1;
    } catch (error) {
      // error-reporting: log-only — counted, and reported once below; the next run tries again.
      failed += 1;
      firstError ??= error;
    }
  }
  if (failed > 0) await reportServerError(firstError, 'youtube_uploads.emails', { sent, to_retry: failed });
  return { sent, failed };
}

/** Failures with one cause make one email. A refused video is a cause of its own: only its text can fix it. */
const causeOf = (upload: YouTubeUpload) => `${upload.accountId}:${upload.problem}:${upload.problem === 'edit' ? upload.id : ''}`;

/**
 * Tell the owner about an upload that just failed. Never throws: the failure is
 * already on the page, and an email that could not go is sent by the next sweep.
 */
export async function emailFailure(workspaceId: string, uploadId: string): Promise<boolean> {
  if (!youtubePageEnabled()) return false;
  const ref = uploadsCollection().doc(uploadId);
  let taken = false;
  try {
    const claimed = await getAdminDb().runTransaction(async (tx) => {
      const all = (await tx.get(uploadsCollection().where('workspaceId', '==', workspaceId))).docs.map((doc) => readUpload(doc.id, doc.data()));
      const upload = all.find((u) => u.id === uploadId);
      if (!upload || upload.status !== 'failed' || !upload.problem || upload.failureEmailAt) return null;
      const told = all.some((u) => u.status === 'failed' && u.failureEmailAt && causeOf(u) === causeOf(upload));
      // Marked either way: the email about this cause covers it.
      tx.update(ref, { failureEmailAt: new Date() });
      if (told) return null;
      return { upload, problem: upload.problem, alsoWaiting: all.filter((u) => u.id !== uploadId && u.accountId === upload.accountId && (u.status === 'scheduled' || (u.status === 'failed' && u.problem === 'reconnect'))).length };
    });
    if (!claimed) return false;
    taken = true;
    const owner = await loadOwner(workspaceId);
    if (!owner) return false;
    const view = uploadView(claimed.upload);
    const channel = await loadChannel(workspaceId, claimed.upload.accountId);
    const email = renderYouTubeFailure({
      ...common(owner),
      problem: claimed.problem,
      title: view.title,
      fileName: view.fileName,
      scheduledFor: view.scheduledFor,
      detail: view.problemDetail,
      channelName: typeof channel?.accountName === 'string' && channel.accountName ? channel.accountName : 'YouTube',
      alsoWaiting: channelConnected(channel) ? 0 : claimed.alsoWaiting,
      pageUrl: pageUrl(owner, '?tab=attention'),
    });
    await deliver(owner, 'failure', email, 1);
    return true;
  } catch (error) {
    await reportServerError(error, 'youtube_uploads.failure_email', { workspaceId });
    if (taken) {
      // error-reporting: log-only — the failure is reported just above; without this the sweep does not try again.
      await ref.update({ failureEmailAt: null }).catch(() => undefined);
    }
    return false;
  }
}
