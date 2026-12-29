import { NextResponse } from 'next/server';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { verifyCronSecretRequest } from '@/lib/cron-secret';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { sweepYouTubeUploads } from '@/lib/youtube-uploads/sweep';
import { publishDuePosts, publishesWithoutQueue } from '@/lib/posts/queueless-publish';

export const dynamic = 'force-dynamic';

/**
 * Publish the posts whose time has come, on a copy with no Cloud Tasks queue.
 *
 * A self-hosted copy calls this every minute from any scheduler (system cron,
 * a CI schedule, a hosted cron service) with `Authorization: Bearer
 * <CRON_SECRET>`. Each run sends every due `scheduled` post to the publish
 * route and sends again, with backoff, a post a transient failure left
 * `scheduled` (`publishDuePosts`). With a queue configured, Cloud Tasks does
 * that and this answers without reading anything.
 */
export async function GET() {
  try {
    if (!(await verifyCronSecretRequest()) && !(await verifyCloudSchedulerRequest())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!publishesWithoutQueue()) {
      return NextResponse.json({ success: true, skipped: 'Cloud Tasks publishes posts on this deployment' });
    }

    const run = await publishDuePosts();
    await sweepYouTubeUploads();
    log.info('cron run completed', { event: 'cron_run_completed', job: 'publish_due', ...run });
    return NextResponse.json({ success: true, ...run });
  } catch (error) {
    await reportServerError(error, 'cron.publish_due');
    return NextResponse.json({ error: 'Failed to publish due posts' }, { status: 500 });
  }
}

export const POST = GET;
