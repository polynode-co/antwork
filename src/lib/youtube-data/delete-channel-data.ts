import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { accountPostCacheRefs } from '@/lib/platforms/account-post-caches';
import { ACCOUNT_SNAPSHOTS } from '@/lib/metrics/follower-snapshots';
import { COMMENT_CACHE_COLLECTION } from '@/lib/comments/cache';
import { YOUTUBE_CONSENTS } from '@/lib/platforms/youtube/consent';
import { isGivenBackAccount } from '@/lib/socials/billable-account';
import { deleteStoredProfilePicture } from '@/lib/socials/picker-pictures';
import { eraseChannelUploads } from '@/lib/youtube-uploads/erase';
import { youtubeRowsByDay, type YouTubeRollupRow } from './rollup-rows';

type Json = Record<string, unknown>;
type Doc = FirebaseFirestore.QueryDocumentSnapshot;

const BATCH = 400;
/** Firestore's limit for an `in` filter. */
const IN_LIMIT = 30;

const POST_SNAPSHOTS = 'post_metric_snapshots';

/**
 * What the account document keeps: Antwork's own record of the connection and
 * the settings the user chose. An allow-list, so a field added later (or left
 * by an old feature) goes unless someone decides it is not YouTube data.
 */
const KEPT_ACCOUNT_FIELDS = [
  'ownerId',
  'connectedBy',
  'workspaceId',
  'platform',
  'accountType',
  'isActive',
  'billingState',
  'connectedAt',
  'firstConnectedAt',
  'pausedAt',
  'posting',
  'postDefaults',
  'unrecoverableSweeps',
  'seedTag',
] as const;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

async function inBatches<T>(items: T[], write: (batch: FirebaseFirestore.WriteBatch, item: T) => void): Promise<void> {
  const db = getAdminDb();
  for (let i = 0; i < items.length; i += BATCH) {
    const batch = db.batch();
    for (const item of items.slice(i, i + BATCH)) write(batch, item);
    await batch.commit();
  }
}

export async function deleteMatching(query: FirebaseFirestore.Query): Promise<void> {
  for (;;) {
    const page = await query.limit(BATCH).get();
    await inBatches(page.docs, (batch, doc) => batch.delete(doc.ref));
    if (page.size < BATCH) return;
  }
}

/** What to remove from a post: the statistics, the video's id and link, the ids of its first comment and playlist. */
function postChanges(post: Json): Json {
  const changes: Json = {};
  if (isObject(post.platformMetrics) && 'youtube' in post.platformMetrics) {
    changes['platformMetrics.youtube'] = FieldValue.delete();
  }
  const status = isObject(post.platformStatus) ? post.platformStatus.youtube : undefined;
  if (isObject(status)) {
    for (const field of ['postId', 'publishedUrl']) {
      if (field in status) changes[`platformStatus.youtube.${field}`] = FieldValue.delete();
    }
  }
  if (post.platform === 'youtube' && isObject(post.firstCommentStatus) && 'commentId' in post.firstCommentStatus) {
    changes['firstCommentStatus.commentId'] = FieldValue.delete();
  }
  // On a published post it is the id YouTube answered with; on a draft, what the user typed.
  const metadata = isObject(post.platformMetadata) && typeof post.accountId === 'string' ? post.platformMetadata[post.accountId] : undefined;
  if (post.platform === 'youtube' && post.status === 'published' && isObject(metadata) && 'playlist' in metadata) {
    changes[`platformMetadata.${post.accountId}.playlist`] = FieldValue.delete();
  }
  return changes;
}

const SUMMED_FIELDS = ['likes', 'comments', 'shares', 'impressions'] as const;

/**
 * A day's rollup with this YouTube row instead of its own, or without one, its
 * totals added up again as `cron/daily-rollup` does; null when it has none.
 */
function rollupWithYouTube(day: Json, row: YouTubeRollupRow | undefined): Json | null {
  const replaced = (value: unknown, youtube: unknown): Json => {
    const rest = { ...(isObject(value) ? value : {}) };
    delete rest.youtube;
    return youtube === undefined ? rest : { ...rest, youtube };
  };
  const listed = (fields: string[] | undefined) => (fields?.length ? fields : undefined);
  const has = ['platforms', 'basis', 'degraded', 'rebased'].some((key) => isObject(day[key]) && 'youtube' in (day[key] as Json));
  if (!has) return null;
  const platforms = replaced(day.platforms, row?.metrics);
  const basis = replaced(day.basis, row?.basis);
  const bases = [...new Set(Object.values(basis).map(String))].sort();
  const sums: Record<string, number | null> = {};
  for (const field of SUMMED_FIELDS) {
    sums[field] = Object.values(platforms).reduce<number>((sum, row) => sum + (Number((row as Json)?.[field]) || 0), 0);
  }
  if (bases.length > 1) sums.impressions = null;
  return {
    platforms,
    basis,
    bases,
    mixedBases: bases.length > 1,
    degraded: replaced(day.degraded, listed(row?.degraded)),
    rebased: replaced(day.rebased, listed(row?.rebased)),
    totals: { ...(isObject(day.totals) ? day.totals : {}), ...sums },
  };
}

/**
 * The daily rollups add every channel of the workspace into one YouTube row,
 * so one channel cannot be taken out of it: the row is added up again from the
 * readings of the channels that stay. A day with none of their readings left
 * loses its YouTube row, because what it holds of the deleted channel cannot
 * be told apart.
 */
async function removeFromRollups(workspaceId: string, staying: ReadonlySet<string>): Promise<void> {
  const rows = await youtubeRowsByDay(workspaceId, staying);
  const days = await getAdminDb().collection('workspaces').doc(workspaceId).collection('daily_metrics').get();
  const changed = days.docs
    .map((doc) => ({ ref: doc.ref, fields: rollupWithYouTube(doc.data(), rows.get(doc.id)) }))
    .filter((day): day is { ref: Doc['ref']; fields: Json } => day.fields !== null);
  await inBatches(changed, (batch, day) => batch.update(day.ref, day.fields));
}

async function deletePictures(workspaceId: string, channelId: string, whole: boolean): Promise<void> {
  if (channelId) await deleteStoredProfilePicture(workspaceId, 'youtube', channelId);
  if (!whole) return;
  // Also the pictures a picker stored for channels left unselected.
  const [files] = await getAdminStorage().bucket().getFiles({ prefix: `social-profiles/${workspaceId}/youtube-` });
  for (const file of files) await file.delete({ ignoreNotFound: true });
}

/** A reply's consent keeps who agreed, how, when and to which text; the video and comment ids go. */
async function stripReplyConsents(workspaceId: string, postIds: Set<string>, whole: boolean): Promise<void> {
  const consents = await getAdminDb().collection(YOUTUBE_CONSENTS).where('workspaceId', '==', workspaceId).get();
  const replies = consents.docs.filter((doc) => {
    const { kind, postId, platformPostId, commentId, replyId } = doc.data();
    if (kind !== 'reply' || !(platformPostId || commentId || replyId)) return false;
    // A reply to a video Antwork did not publish names no post, so no channel.
    return whole || !postId || postIds.has(String(postId));
  });
  await inBatches(replies, (batch, doc) => batch.update(doc.ref, { platformPostId: null, commentId: null, replyId: null }));
}

/**
 * Delete what Antwork stored from the YouTube API for one connected channel:
 * tokens, channel details and picture, videos approved on the YouTube page and their copies, cached videos, follower counts, video
 * statistics (on the post, per day and in the rollups), video, link and
 * comment ids. The posts stay, as the workspace's own writing and files, and
 * so does an empty account document: posts point at it, and a reconnect of a
 * revoked channel fills it again.
 *
 * With no other channel connected in the workspace, it clears the whole
 * workspace, so rows no longer tied to an account go too.
 *
 * Throws on the first failure. Every step can run again, and the account
 * document goes last: until then its stamp makes the sweep try again.
 */
export async function deleteYouTubeChannelData(accountDocId: string): Promise<void> {
  const db = getAdminDb();
  const ref = db.collection('social_accounts').doc(accountDocId);
  const account = (await ref.get()).data();
  if (!account || account.platform !== 'youtube') return;
  const workspaceId = typeof account.workspaceId === 'string' ? account.workspaceId : '';

  const channels = workspaceId
    ? await db.collection('social_accounts').where('workspaceId', '==', workspaceId).where('platform', '==', 'youtube').get()
    : { docs: [] as Doc[] };
  const holding = channels.docs.filter((doc) => doc.id !== accountDocId && !doc.get('youtubeDataDeletedAt'));
  // An active channel is connected whatever its billing state says: an older
  // reconnect could leave `released` or `abandoned` on it.
  const others = holding.filter((doc) => doc.get('isActive') === true || !isGivenBackAccount(doc.data()));
  const whole = workspaceId !== '' && others.length === 0;

  const posts = await db
    .collection('posts')
    .where(whole ? 'workspaceId' : 'accountId', '==', whole ? workspaceId : accountDocId)
    .select('accountId', 'platform', 'status', 'platformMetrics', 'platformStatus', 'platformMetadata', 'firstCommentStatus')
    .get();
  const postIds = posts.docs.map((doc) => doc.id);

  // The statistics first: a post's own copy is what a rerun does not need to find them.
  const snapshots = db.collection(POST_SNAPSHOTS).where('platform', '==', 'youtube');
  await deleteMatching(snapshots.where('accountId', '==', accountDocId));
  if (whole) {
    await deleteMatching(snapshots.where('workspaceId', '==', workspaceId));
  } else {
    // Older rows carry no accountId.
    for (let i = 0; i < postIds.length; i += IN_LIMIT) {
      await deleteMatching(snapshots.where('postId', 'in', postIds.slice(i, i + IN_LIMIT)));
    }
  }
  // A disconnected channel still inside its grace keeps its numbers until its own turn.
  if (workspaceId) await removeFromRollups(workspaceId, new Set(whole ? [] : holding.map((doc) => doc.id)));

  const changed = posts.docs
    .map((doc) => ({ ref: doc.ref, fields: postChanges(doc.data()) }))
    .filter((post) => Object.keys(post.fields).length > 0);
  await inBatches(changed, (batch, post) => batch.update(post.ref, post.fields));

  // Videos approved on the YouTube page, with their private copies.
  await eraseChannelUploads(accountDocId);

  await inBatches(accountPostCacheRefs<FirebaseFirestore.DocumentReference>(db, accountDocId), (batch, cache) => batch.delete(cache));
  await deleteMatching(db.collection(ACCOUNT_SNAPSHOTS).where('accountId', '==', accountDocId));
  await deleteMatching(db.collection(COMMENT_CACHE_COLLECTION).where('accountId', '==', accountDocId));
  if (workspaceId) {
    await stripReplyConsents(workspaceId, new Set(postIds), whole);
    const channelId = typeof account.accountId === 'string' ? account.accountId : '';
    const pictureInUse = others.some((doc) => doc.get('accountId') === channelId);
    await deletePictures(workspaceId, pictureInUse ? '' : channelId, whole);
    const workspace = db.collection('workspaces').doc(workspaceId);
    if ((await workspace.get()).exists) await workspace.update({ connectionsModifiedAt: Timestamp.now() });
  }

  await db.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data();
    // Reconnected, or its document deleted, while this ran: nothing left to empty.
    if (!current?.youtubeDataDeleteAfter) return;
    tx.set(ref, {
      ...Object.fromEntries(KEPT_ACCOUNT_FIELDS.filter((field) => field in current).map((field) => [field, current[field]])),
      accountId: '',
      accountName: 'YouTube',
      accountHandle: '',
      profileImageUrl: null,
      tokenHealthStatus: 'needs_reconnection',
      youtubeDataDeletedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
  });
}
