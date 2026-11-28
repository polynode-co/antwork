import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { log } from '@/lib/log';
import { parsePlatformError } from '@/lib/platforms/common/error-parser';
import type { PlatformError, PlatformSuccess, SocialAccount } from '@/types/database';
import { fetchTikTokPublishStatus } from './publish-status';
import { tiktokVideoUrl, type TikTokPublishStatus } from './post-url';

/**
 * A TikTok post sent to the creator's TikTok app (`waiting_in_app`), once the
 * creator has done something with it there.
 *
 * TikTok's Get Post Status for an inbox upload reads `SEND_TO_USER_INBOX`
 * until the creator posts it from the TikTok app, then `PUBLISH_COMPLETE`;
 * the video id comes only once the post is public and has passed moderation
 * (`publicaly_available_post_id`).
 * https://developers.tiktok.com/doc/content-posting-api-reference-get-video-status
 *
 * The 6-hourly metrics cron asks for each waiting post: posted in the app, the
 * post becomes `published` (with the publish id as its `postId` until TikTok
 * gives the video id, which the metrics refresh then swaps in, as for any
 * TikTok post); `FAILED`, it becomes `failed` with TikTok's reason. Anything
 * else, it keeps waiting. `publishedAt` is when this check saw it posted:
 * TikTok does not say when the creator posted it.
 */

/** Waiting posts one run asks about. TikTok allows 5 waiting per creator a day, so this is generous. */
const SETTLE_BATCH = 200;
/** Past this, a post is left as it is: TikTok's notification is long gone. */
const SETTLE_MAX_AGE_MS = 30 * 86_400_000;

type Json = Record<string, unknown>;

export type SentToAppUpdate =
  | { kind: 'posted'; update: Json }
  | { kind: 'failed'; update: Json }
  | null;

/** What to write for one waiting post, from TikTok's answer. Null: still waiting. */
export function sentToAppUpdate(status: TikTokPublishStatus, publishId: string, now: Timestamp): SentToAppUpdate {
  if (status.status === 'PUBLISH_COMPLETE') {
    const url = tiktokVideoUrl(status.videoId);
    const success: PlatformSuccess = {
      status: 'success',
      postId: status.videoId ?? publishId,
      publishId,
      ...(url ? { publishedUrl: url } : {}),
      ...(status.videoId ? { videoIdExact: true } : {}),
    };
    return {
      kind: 'posted',
      update: { 'platformStatus.tiktok': success, status: 'published', publishedAt: now, updatedAt: now },
    };
  }
  if (status.status === 'FAILED') {
    const errorMessage = `TikTok upload failed: ${status.failReason || 'Unknown error'}`;
    const failure: PlatformError = {
      status: 'failed',
      errorMessage,
      actionableAdvice: parsePlatformError(new Error(errorMessage), 'tiktok').actionableAdvice,
      failedAt: now,
    };
    return {
      kind: 'failed',
      update: { 'platformStatus.tiktok': failure, status: 'failed', errorMessage, updatedAt: now },
    };
  }
  return null;
}

function millis(value: unknown): number | null {
  const v = value as { toMillis?: () => number } | null | undefined;
  return typeof v?.toMillis === 'function' ? v.toMillis() : null;
}

/** Ask TikTok about every post waiting in a creator's TikTok app, and move on the ones it answers for. Never throws. */
export async function settleSentToAppPosts(nowMs: number = Date.now()): Promise<{ checked: number; posted: number; failed: number }> {
  const out = { checked: 0, posted: 0, failed: 0 };
  const db = getAdminDb();
  let snaps;
  try {
    snaps = await db.collection('posts').where('status', '==', 'waiting_in_app').limit(SETTLE_BATCH).get();
  } catch (error) {
    // error-reporting: log-only — the next 6-hourly run asks again
    log.warn('tiktok sent-to-app query failed', { job: 'metrics_refresh', error: error instanceof Error ? error.message : String(error) });
    return out;
  }
  for (const doc of snaps.docs) {
    const data = doc.data() as Json;
    const sentAt = millis(data.sentToAppAt) ?? millis(data.updatedAt);
    if (sentAt !== null && nowMs - sentAt > SETTLE_MAX_AGE_MS) continue;
    const entry = (data.platformStatus as Json | undefined)?.tiktok as Json | undefined;
    const publishId = typeof entry?.publishId === 'string' ? entry.publishId : null;
    const accountId = typeof data.accountId === 'string' ? data.accountId : null;
    if (!publishId || !accountId) continue;
    try {
      const accountSnap = await db.collection('social_accounts').doc(accountId).get();
      if (!accountSnap.exists) continue;
      const account = { id: accountSnap.id, ...accountSnap.data() } as SocialAccount;
      out.checked++;
      const verdict = sentToAppUpdate(await fetchTikTokPublishStatus(account, publishId), publishId, Timestamp.fromMillis(nowMs));
      if (!verdict) continue;
      await doc.ref.update({ ...verdict.update, ...(data.ourSideFailure ? { ourSideFailure: FieldValue.delete() } : {}) });
      out[verdict.kind]++;
    } catch (error) {
      // error-reporting: log-only — TikTok's answer (a dead token, a rate
      // limit) or a failed read; the post keeps waiting and is asked again
      log.warn('tiktok sent-to-app status read failed', {
        job: 'metrics_refresh',
        postId: doc.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  if (out.checked) log.info('tiktok sent-to-app settled', { job: 'metrics_refresh', ...out });
  return out;
}
