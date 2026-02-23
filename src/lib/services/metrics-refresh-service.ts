import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { SocialAccount, ScheduledPost, PlatformSuccess } from '@/types/database';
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

      // Extract platformPostId from the status
      const platformPostId = extractPlatformPostId(status, workspaceAccounts);
      if (!platformPostId) {
        result.skipped++;
        continue;
      }

      // Find a matching social account for this platform
      const account = workspaceAccounts.find(a => a.platform === platform);
      if (!account) {
        result.skipped++;
        continue;
      }

      try {
        const fetcher = METRICS_FETCHERS[platform];
        const metrics = await fetcher(account, platformPostId);

        metricsUpdate[`platformMetrics.${platform}`] = {
          metrics,
          fetchedAt: admin.firestore.FieldValue.serverTimestamp(),
          platformPostId,
        };
        anyUpdated = true;
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.error(`Failed to fetch ${platform} metrics for post ${post.id}:`, errorMessage);
        result.failed++;
        result.errors.push({ postId: post.id, platform, error: errorMessage });
      }

      // Small delay between platform API calls to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 200));
    }

    // Write metrics to Firestore
    if (anyUpdated) {
      try {
        await post._ref.update({
          ...metricsUpdate,
          metricsUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        result.updated++;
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
 * Extract the platform post ID from a platform status entry.
 */
function extractPlatformPostId(
  status: string | { status: string; postId?: string; accountResults?: Record<string, { postId?: string }> },
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  accounts: SocialAccount[]
): string | null {
  if (typeof status === 'string') return null;
  if (status.status !== 'success') return null;

  const successStatus = status as PlatformSuccess;

  // Check direct postId first
  if (successStatus.postId) return successStatus.postId;

  // Check accountResults
  if (successStatus.accountResults) {
    for (const accountId of Object.keys(successStatus.accountResults)) {
      const accountResult = successStatus.accountResults[accountId];
      if (accountResult.postId) return accountResult.postId;
    }
  }

  return null;
}
