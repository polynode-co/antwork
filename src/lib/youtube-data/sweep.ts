import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { log } from '@/lib/log';
import { reportServerError } from '@/lib/server-error-reporting';
import { youtubeGrantState } from '@/lib/platforms/youtube/token';
import { YOUTUBE_CONSENTS } from '@/lib/platforms/youtube/consent';
import { isGivenBackAccount } from '@/lib/socials/billable-account';
import { releaseConnection } from '@/lib/socials/release-connection';
import { isSeededAccount } from '@/lib/socials/seeded-accounts';
import { eraseWorkspaceUploads, forgetApprover } from '@/lib/youtube-uploads/erase';
import { deleteMatching, deleteYouTubeChannelData } from './delete-channel-data';
import { clearedYouTubeDeletion, isErasureReason, millisOf, youtubeDeletionStamp } from './stamp';

type Doc = FirebaseFirestore.QueryDocumentSnapshot;

/** Channels handled per run. The run is every 15 minutes, so this is a ceiling, not a pace. */
const PER_RUN = 50;

type Outcome = 'deleted' | 'kept' | 'waiting';

async function settle(due: Doc, now: number): Promise<Outcome> {
  // Read again: a run takes a while, and the user may have reconnected since the query.
  const doc = await due.ref.get();
  const account = doc.data();
  const after = millisOf(account?.youtubeDataDeleteAfter);
  if (!account || after === null || after > now) return 'kept';

  if (isErasureReason(account.youtubeDataDeleteReason)) {
    await releaseConnection({ id: doc.id, ref: doc.ref, data: () => account }, 'youtube_deletion');
  } else if (!isGivenBackAccount(account)) {
    // Still a connection: a revoked one, or one reconnected since. Google says
    // which, right before anything is deleted.
    const grant = await youtubeGrantState(account.refreshToken as string | undefined);
    if (grant === 'valid') {
      await doc.ref.update(clearedYouTubeDeletion());
      return 'kept';
    }
    if (grant === 'unknown' && now < (millisOf(account.youtubeDataDeleteBy) ?? 0)) return 'waiting';
  }
  await deleteYouTubeChannelData(doc.id);
  return 'deleted';
}

export interface YouTubeDeletionRun {
  deleted: number;
  kept: number;
  waiting: number;
  failed: number;
  /** Failed or waiting past the day they had to be done by. */
  overdue: number;
}

/**
 * Delete the YouTube data of every channel whose time has come
 * (`youtubeDeletionStamp`). Rides on `cron/connect-sweep`.
 *
 * A channel that fails keeps its stamp and is tried again on the next run. The
 * failure is reported once per run, and again under its own name once a
 * channel is past its limit.
 */
export async function sweepYouTubeDeletions(now = Date.now()): Promise<YouTubeDeletionRun> {
  const due = await getAdminDb()
    .collection('social_accounts')
    .where('youtubeDataDeleteAfter', '<=', Timestamp.fromMillis(now))
    .orderBy('youtubeDataDeleteAfter')
    .limit(PER_RUN)
    .get();

  const run: YouTubeDeletionRun = { deleted: 0, kept: 0, waiting: 0, failed: 0, overdue: 0 };
  let firstError: unknown;
  for (const doc of due.docs) {
    let done = false;
    try {
      const outcome = await settle(doc, now);
      run[outcome] += 1;
      done = outcome !== 'waiting';
    } catch (error) {
      // error-reporting: log-only — counted, and reported once below.
      run.failed += 1;
      firstError ??= error;
    }
    if (!done && now >= (millisOf(doc.get('youtubeDataDeleteBy')) ?? Infinity)) run.overdue += 1;
  }

  if (run.failed > 0) await reportServerError(firstError, 'youtube_deletion.sweep', { ...run });
  if (run.overdue > 0) {
    await reportServerError(new Error('YouTube data is past its deletion limit'), 'youtube_deletion.overdue', { ...run });
  }
  if (due.docs.length > 0) {
    // Not `failed`: the cron failure-rate metrics filter on that name (see `cron/connect-sweep`).
    log.info('youtube data deletions swept', {
      job: 'youtube_deletion',
      channels_deleted: run.deleted,
      channels_kept: run.kept,
      channels_waiting: run.waiting,
      channels_to_retry: run.failed,
      channels_overdue: run.overdue,
    });
  }
  return run;
}

/**
 * Notice permission revoked at Google on the channels no token refresh reaches:
 * paused ones, ones a failed publish switched off, and ones already marked for
 * reconnection. The rest are refreshed every night, which stamps them itself.
 * Rides on `cron/refresh-tokens`, once a day. Returns how many it stamped.
 */
export async function stampRevokedChannels(): Promise<number> {
  const channels = await getAdminDb().collection('social_accounts').where('platform', '==', 'youtube').get();
  let stamped = 0;
  for (const doc of channels.docs) {
    const account = doc.data();
    const unseen = account.isActive !== true || account.tokenHealthStatus === 'needs_reconnection';
    if (!unseen || account.youtubeDataDeleteAfter || account.youtubeDataDeletedAt) continue;
    if (isGivenBackAccount(account) || isSeededAccount(account)) continue;
    if ((await youtubeGrantState(account.refreshToken)) !== 'revoked') continue;
    await doc.ref.update(youtubeDeletionStamp(account, 'revoked'));
    stamped += 1;
  }
  return stamped;
}

/**
 * Delete these channels' data now, for someone who asked. Each is stamped
 * first, so what fails here is finished by the sweep. Reports the failures and
 * returns how many there were.
 */
export async function eraseYouTubeChannels(docs: Doc[], reason: 'deletion_request' | 'account_deleted'): Promise<number> {
  const channels = docs.filter((doc) => doc.get('platform') === 'youtube');
  for (const doc of channels) {
    const stamp = youtubeDeletionStamp(doc.data(), reason, { immediate: true });
    if (Object.keys(stamp).length > 0) await doc.ref.update(stamp);
  }
  let failed = 0;
  for (const doc of channels) {
    try {
      await deleteYouTubeChannelData(doc.id);
    } catch (error) {
      failed += 1;
      await reportServerError(error, 'youtube_deletion.erase', { reason });
    }
  }
  return failed;
}

/**
 * Account deletion: every channel the user pays for or has in a workspace, and the consent records
 * the user gave or that belong to their workspaces. Runs before anything else
 * is deleted and throws when it could not finish, so the deletion is not
 * reported as done; the channels are finished by the sweep either way.
 */
export async function eraseYouTubeDataOfUser(userId: string): Promise<void> {
  const db = getAdminDb();
  const accounts = db.collection('social_accounts');
  const workspaces = await db.collection('workspaces').where('ownerId', '==', userId).get();
  // By workspace too: deleting the workspace deletes these documents, whoever they name.
  const found = [await accounts.where('ownerId', '==', userId).get()];
  for (const workspace of workspaces.docs) found.push(await accounts.where('workspaceId', '==', workspace.id).get());
  const channels = new Map(found.flatMap((page) => page.docs).map((doc) => [doc.id, doc]));
  const failed = await eraseYouTubeChannels([...channels.values()], 'account_deleted');

  await deleteMatching(db.collection(YOUTUBE_CONSENTS).where('userId', '==', userId));
  for (const workspace of workspaces.docs) {
    await deleteMatching(db.collection(YOUTUBE_CONSENTS).where('workspaceId', '==', workspace.id));
    await eraseWorkspaceUploads(workspace.id);
  }
  await forgetApprover(userId);
  if (failed > 0) throw new Error('YouTube data deletion did not finish');
}
