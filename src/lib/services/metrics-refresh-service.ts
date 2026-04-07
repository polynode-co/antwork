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

  const posts: (ScheduledPost & { _ref: FirebaseFirestore.DocumentReference })[] = postsSnapshot.docs.map(doc => {
    const data = doc.data();
    return {
      id: doc.id,
      _ref: doc.ref,
      ...data,
      scheduledFor: data.scheduledFor?.toDate?.() ?? new Date(data.scheduledFor),
      createdAt: data.createdAt?.toDate?.() ?? new Date(data.createdAt),
      updatedAt: data.updatedAt?.toDate?.() ?? new Date(data.updatedAt),
      publishedAt: data.publishedAt?.toDate?.() ?? (data.publishedAt ? new Date(data.publishedAt) : undefined),
    } as ScheduledPost & { _ref: FirebaseFirestore.DocumentReference };
  });

  result.total = posts.length;
  console.log(`Found ${posts.length} published posts to fetch metrics for`);

  // Cache social accounts by workspace to avoid repeated queries
  const accountsByWorkspace = new Map<string, SocialAccount[]>();

  for (const post of posts) {
    const workspaceId = post.workspaceId;

    // Load social accounts for this workspace (cached)
    if (!accountsByWorkspace.has(workspaceId)) {
      const accountsSnapshot = await adminDb
        .collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('isActive', '==', true)
        .get();

      const accounts: SocialAccount[] = accountsSnapshot.docs.map(doc => {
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

      accountsByWorkspace.set(workspaceId, accounts);
    }

    const workspaceAccounts = accountsByWorkspace.get(workspaceId) || [];
    const metricsUpdate: Record<string, unknown> = {};
    let anyUpdated = false;

    // Process each platform that has a successful status
    if (!post.platformStatus) {
      result.skipped++;
      continue;
    }

    for (const [platform, status] of Object.entries(post.platformStatus)) {
      if (!isMetricsSupportedPlatform(platform)) continue;

      // Get all account-postId pairs for this platform
      const accountPostIds = extractAllAccountPostIds(status, workspaceAccounts, platform);
      if (accountPostIds.length === 0) {
        result.skipped++;
        continue;
      }

      // Fetch metrics for each account and aggregate
      const aggregatedMetrics: PostMetrics = { likes: 0, comments: 0, shares: 0, impressions: 0 };
      let anyAccountFetched = false;

      for (const { account, postId } of accountPostIds) {
        try {
          const fetcher = METRICS_FETCHERS[platform];
          const metrics = await fetcher(account, postId);

          // Aggregate metrics across accounts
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
          result.failed++;
          result.errors.push({ postId: post.id, platform, error: errorMessage });
        }

        // Small delay between platform API calls to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, 200));
      }

      if (anyAccountFetched) {
        metricsUpdate[`platformMetrics.${platform}`] = {
          metrics: aggregatedMetrics,
          fetchedAt: admin.firestore.FieldValue.serverTimestamp(),
        };
        anyUpdated = true;
      }
    }

    // Write metrics to Firestore (latest snapshot, denormalized for fast reads)
    if (anyUpdated) {
      try {
        await post._ref.update({
          ...metricsUpdate,
          metricsUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        result.updated++;

        // Append a daily history snapshot per (post × platform). The doc ID is
        // the UTC date so multiple cron ticks within the same day overwrite the
        // same row with the latest cumulative numbers — we store one snapshot
        // per day per post, holding the lifetime totals as of that day.
        const dateKey = new Date().toISOString().split('T')[0]; // YYYY-MM-DD UTC
        const historyRef = post._ref.collection('metrics_history').doc(dateKey);

        // Build per-platform snapshot map from the metricsUpdate we just wrote.
        // Keys look like "platformMetrics.linkedin", "platformMetrics.x".
        const snapshotPlatforms: Record<string, PostMetrics> = {};
        for (const [field, value] of Object.entries(metricsUpdate)) {
          const platform = field.split('.')[1];
          if (!platform) continue;
          const v = value as { metrics?: PostMetrics };
          if (v?.metrics) snapshotPlatforms[platform] = v.metrics;
        }

        try {
          await historyRef.set(
            {
              date: dateKey,
              platforms: snapshotPlatforms,
              recordedAt: admin.firestore.FieldValue.serverTimestamp(),
              workspaceId: post.workspaceId,
              ownerId: (post as ScheduledPost & { ownerId?: string }).ownerId ?? null,
            },
            { merge: true }
          );
        } catch (snapshotErr) {
          // Don't fail the whole refresh if a single snapshot write fails.
          console.error(
            `Failed to write metrics_history snapshot for post ${post.id} on ${dateKey}:`,
            snapshotErr instanceof Error ? snapshotErr.message : String(snapshotErr)
          );
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.error(`Failed to write metrics for post ${post.id}:`, errorMessage);
        result.failed++;
        result.errors.push({ postId: post.id, platform: 'firestore', error: errorMessage });
      }
    } else {
      result.skipped++;
    }

    // Small delay between posts to spread API load
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  return result;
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
