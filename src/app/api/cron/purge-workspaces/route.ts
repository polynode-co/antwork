import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getAdminDb } from '@/lib/firebase-admin';
import { hardDeleteWorkspace } from '@/lib/workspace-hard-delete';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * Verify request is from Cloud Scheduler
 */
function verifyCloudSchedulerRequest(): boolean {
  const headersList = headers();
  const schedulerHeader = headersList.get('X-CloudScheduler');
  const cronHeader = headersList.get('X-Appengine-Cron');
  return !!(schedulerHeader || cronHeader);
}

/**
 * Purge expired soft-deleted workspaces
 * Called by Cloud Scheduler daily at 3:00 AM UTC
 *
 * Queries workspaces where isActive == false AND purgeAfter <= now,
 * then permanently deletes each one using hardDeleteWorkspace.
 */
export async function GET() {
  try {
    if (!verifyCloudSchedulerRequest()) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }

    console.log('[Purge Workspaces] Starting purge of expired soft-deleted workspaces...');

    const now = new Date();

    // Query soft-deleted workspaces past their grace period
    const expiredQuery = await adminDb.collection('workspaces')
      .where('isActive', '==', false)
      .where('purgeAfter', '<=', now)
      .get();

    console.log(`[Purge Workspaces] Found ${expiredQuery.docs.length} expired workspaces to purge`);

    const results = {
      purged: 0,
      failed: 0,
      errors: [] as string[],
    };

    for (const workspaceDoc of expiredQuery.docs) {
      const workspaceId = workspaceDoc.id;
      try {
        console.log(`[Purge Workspaces] Purging workspace: ${workspaceId}`);
        await hardDeleteWorkspace(workspaceId);
        results.purged++;
        console.log(`[Purge Workspaces] Successfully purged workspace: ${workspaceId}`);
      } catch (error) {
        results.failed++;
        const errorMessage = `Failed to purge workspace ${workspaceId}: ${error instanceof Error ? error.message : 'Unknown error'}`;
        results.errors.push(errorMessage);
        console.error(`[Purge Workspaces] ${errorMessage}`);
      }
    }

    console.log(`[Purge Workspaces] Purge complete:`, results);

    return NextResponse.json({
      success: true,
      ...results,
    });
  } catch (error) {
    console.error('[Purge Workspaces] Error in purge job:', error);
    return NextResponse.json(
      {
        error: 'Failed to purge workspaces',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
