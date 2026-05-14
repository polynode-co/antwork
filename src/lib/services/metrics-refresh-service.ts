import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { SocialAccount, ScheduledPost, PlatformSuccess, PostMetrics } from '@/types/database';
import { METRICS_FETCHERS, isMetricsSupportedPlatform } from '@/lib/platforms/metrics';

const adminDb = getAdminDb();

interface MetricsRefreshResult {
  total: number;
  updated: number;
  failed: number;
  skipped: number;
  errors: Array<{ postId: string; platform: string; error: string }>;
}

type PostWithRef = ScheduledPost & { _ref: FirebaseFirestore.DocumentReference };

interface RefreshOnePostOutcome {
  status: 'updated' | 'skipped' | 'failed';
  platformMetrics: Record<string, PostMetrics>;
  errors: Array<{ postId: string; platform: string; error: string }>;
}

/**
 * Refresh metrics for a single post: hit each connected platform's API, write
 * the aggregated numbers + a daily history snapshot back to Firestore, and
 * return what we wrote.
 *
 * Shared between the 6h cron (`fetchAllPostMetrics`) and the on-demand MCP
 * path (`refreshPostsByIds`). Sleeps 200 ms between account fetches to spread
 * platform API load.
 */
async function refreshOnePost(
  post: PostWithRef,
  workspaceAccounts: SocialAccount[],
): Promise<RefreshOnePostOutcome> {
  const errors: Array<{ postId: string; platform: string; error: string }> = [];
  const platformMetrics: Record<string, PostMetrics> = {};
  const metricsUpdate: Record<string, unknown> = {};

  if (!post.platformStatus) {
    return { status: 'skipped', platformMetrics, errors };
  }

  let anyUpdated = false;

  for (const [platform, status] of Object.entries(post.platformStatus)) {
    if (!isMetricsSupportedPlatform(platform)) continue;

    const accountPostIds = extractAllAccountPostIds(status, workspaceAccounts, platform);
    if (accountPostIds.length === 0) continue;

    const aggregatedMetrics: PostMetrics = { likes: 0, comments: 0, shares: 0, impressions: 0 };
    let anyAccountFetched = false;

    for (const { account, postId } of accountPostIds) {
      try {
        const fetcher = METRICS_FETCHERS[platform];
        const metrics = await fetcher(account, postId);

        aggregatedMetrics.likes += metrics.likes || 0;
        aggregatedMetrics.comments += metrics.comments || 0;
        aggregatedMetrics.shares += metrics.shares || 0;
        aggregatedMetrics.impressions += metrics.impressions || 0;
        if (metrics.saves != null) aggregatedMetrics.saves = (aggregatedMetrics.saves || 0) + metrics.saves;
        if (metrics.clicks != null) aggregatedMetrics.clicks = (aggregatedMetrics.clicks || 0) + metrics.clicks;
        if (metrics.reach != null) aggregatedMetrics.reach = (aggregatedMetrics.reach || 0) + metrics.reach;
        if (metrics.bookmarks != null) aggregatedMetrics.bookmarks = (aggregatedMetrics.bookmarks || 0) + metrics.bookmarks;
        anyAccountFetched = true;
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.error(`Failed to fetch ${platform} metrics for post ${post.id} (account ${account.id}):`, errorMessage);
        errors.push({ postId: post.id, platform, error: errorMessage });
      }
      // Small delay between platform API calls to avoid rate limiting.
      await new Promise(resolve => setTimeout(resolve, 200));
    }

    if (anyAccountFetched) {
      metricsUpdate[`platformMetrics.${platform}`] = {
        metrics: aggregatedMetrics,
        fetchedAt: admin.firestore.Timestamp.now(),
      };
      platformMetrics[platform] = aggregatedMetrics;
      anyUpdated = true;
    }
  }

  if (!anyUpdated) {
    return { status: errors.length ? 'failed' : 'skipped', platformMetrics, errors };
  }

  try {
    await post._ref.update({
      ...metricsUpdate,
      metricsUpdatedAt: admin.firestore.Timestamp.now(),
    });

    // Append a daily history snapshot per (post × platform). The doc ID is
    // the UTC date so multiple refreshes within the same day overwrite the
    // same row — one snapshot per day per post holds the lifetime totals as
    // of that day.
    const dateKey = new Date().toISOString().split('T')[0];
    const historyRef = post._ref.collection('metrics_history').doc(dateKey);

    try {
      await historyRef.set(
        {
          date: dateKey,
          platforms: platformMetrics,
          recordedAt: admin.firestore.Timestamp.now(),
          workspaceId: post.workspaceId,
          ownerId: (post as ScheduledPost & { ownerId?: string }).ownerId ?? null,
        },
        { merge: true },
      );
    } catch (snapshotErr) {
      // Don't fail the whole refresh if a single snapshot write fails.
      console.error(
        `Failed to write metrics_history snapshot for post ${post.id} on ${dateKey}:`,
        snapshotErr instanceof Error ? snapshotErr.message : String(snapshotErr),
      );
    }

    return { status: 'updated', platformMetrics, errors };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error(`Failed to write metrics for post ${post.id}:`, errorMessage);
    errors.push({ postId: post.id, platform: 'firestore', error: errorMessage });
    return { status: 'failed', platformMetrics, errors };
  }
}

async function loadWorkspaceAccounts(workspaceId: string): Promise<SocialAccount[]> {
  const snapshot = await adminDb
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('isActive', '==', true)
    .get();
  return snapshot.docs.map(doc => {
    const data = doc.data();
    return {
      id: doc.id,
      ...data,
      connectedAt: data.connectedAt?.toDate?.(),
      lastSyncAt: data.lastSyncAt?.toDate?.(),
      expiresAt: data.expiresAt?.toDate?.(),
      lastHealthCheckAt: data.lastHealthCheckAt?.toDate?.(),
    } as SocialAccount;
  });
}

function hydratePost(doc: FirebaseFirestore.QueryDocumentSnapshot | FirebaseFirestore.DocumentSnapshot): PostWithRef {
  const data = doc.data() ?? {};
  return {
    id: doc.id,
    _ref: doc.ref,
    ...data,
    scheduledFor: data.scheduledFor?.toDate?.() ?? new Date(data.scheduledFor),
    createdAt: data.createdAt?.toDate?.() ?? new Date(data.createdAt),
    updatedAt: data.updatedAt?.toDate?.() ?? new Date(data.updatedAt),
    publishedAt: data.publishedAt?.toDate?.() ?? (data.publishedAt ? new Date(data.publishedAt) : undefined),
  } as PostWithRef;
}

/**
 * Fetch and update engagement metrics for all recently published posts.
 *
 * Queries posts published within `maxAgeDays`, fetches metrics from each
 * platform's API, and batch-writes results to Firestore.
 */
export async function fetchAllPostMetrics(maxAgeDays: number = 30): Promise<MetricsRefreshResult> {
  const result: MetricsRefreshResult = {
    total: 0,
    updated: 0,
    failed: 0,
    skipped: 0,
    errors: [],
  };

  // Query published posts from the last N days
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - maxAgeDays);

  // Query posts collection group (posts are nested under workspaces)
  const postsSnapshot = await adminDb
    .collectionGroup('posts')
    .where('status', '==', 'published')
    .where('publishedAt', '>=', cutoffDate)
    .get();

  const posts = postsSnapshot.docs.map(hydratePost);
  result.total = posts.length;
  console.log(`Found ${posts.length} published posts to fetch metrics for`);

  const accountsByWorkspace = new Map<string, SocialAccount[]>();

  for (const post of posts) {
    if (!accountsByWorkspace.has(post.workspaceId)) {
      accountsByWorkspace.set(post.workspaceId, await loadWorkspaceAccounts(post.workspaceId));
    }
    const outcome = await refreshOnePost(post, accountsByWorkspace.get(post.workspaceId) ?? []);
    if (outcome.status === 'updated') result.updated++;
    else if (outcome.status === 'failed') result.failed++;
    else result.skipped++;
    result.errors.push(...outcome.errors);

    // Small delay between posts to spread API load
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  return result;
}

interface RefreshByIdsResult {
  workspaceId: string;
  requested: number;
  results: Array<{
    postId: string;
    status: 'updated' | 'skipped' | 'failed' | 'not_found' | 'unauthorized';
    platformMetrics?: Record<string, PostMetrics>;
    errors?: Array<{ platform: string; error: string }>;
  }>;
}

/**
 * On-demand refresh for a specific list of posts. Loads the workspace's
 * social accounts once, then runs `refreshOnePost` for each requested ID.
 *
 * Caller is responsible for capping the list size — runtime grows linearly
 * with the number of (post × account × platform) tuples and each platform
 * API call adds 200 ms of throttling latency.
 */
export async function refreshPostsByIds(
  workspaceId: string,
  postIds: string[],
): Promise<RefreshByIdsResult> {
  const accounts = await loadWorkspaceAccounts(workspaceId);

  const results: RefreshByIdsResult['results'] = [];
  for (const postId of postIds) {
    const doc = await adminDb.collection('posts').doc(postId).get();
    if (!doc.exists) {
      results.push({ postId, status: 'not_found' });
      continue;
    }
    if ((doc.data() ?? {}).workspaceId !== workspaceId) {
      results.push({ postId, status: 'unauthorized' });
      continue;
    }
    const post = hydratePost(doc);
    const outcome = await refreshOnePost(post, accounts);
    results.push({
      postId,
      status: outcome.status,
      platformMetrics: Object.keys(outcome.platformMetrics).length ? outcome.platformMetrics : undefined,
      errors: outcome.errors.length ? outcome.errors.map(({ platform, error }) => ({ platform, error })) : undefined,
    });
  }

  return { workspaceId, requested: postIds.length, results };
}

/**
 * Extract all account + postId pairs from a platform status entry.
 * Handles both single-account (direct postId) and multi-account (accountResults) cases.
 */
function extractAllAccountPostIds(
  status: string | { status: string; postId?: string; accountResults?: Record<string, { postId?: string }> },
  accounts: SocialAccount[],
  platform: string
): Array<{ account: SocialAccount; postId: string }> {
  if (typeof status === 'string') return [];
  if (status.status !== 'success') return [];

  const successStatus = status as PlatformSuccess;
  const results: Array<{ account: SocialAccount; postId: string }> = [];

  // Check accountResults first (multi-account case)
  if (successStatus.accountResults) {
    for (const [accountId, accountResult] of Object.entries(successStatus.accountResults)) {
      if (!accountResult.postId) continue;
      const account = accounts.find(a => a.id === accountId && a.platform === platform);
      if (account) {
        results.push({ account, postId: accountResult.postId });
      }
    }
  }

  // Fallback to direct postId (single-account case)
  if (results.length === 0 && successStatus.postId) {
    const account = accounts.find(a => a.platform === platform);
    if (account) {
      results.push({ account, postId: successStatus.postId });
    }
  }

  return results;
}
