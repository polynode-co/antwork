import { CloudTasksService } from '@/services/cloud-tasks-service';
import { earlyReadDelaysSeconds } from '@/lib/metrics/refresh-cadence';
import { log } from '@/lib/log';

/**
 * Queue a just-published post's early metrics reads (`refresh-cadence.ts`,
 * "Extra reads in a post's first hours"). Never throws: a post whose early
 * reads could not be queued is read on view and by the schedule, as before.
 */
export async function queueEarlyReads(postId: string, platform: string | undefined): Promise<void> {
  for (const delay of earlyReadDelaysSeconds(platform)) {
    try {
      await CloudTasksService.enqueueMetricsEarlyRead({ postId }, delay);
    } catch (error) {
      // error-reporting: log-only — best effort on top of the schedule; the
      // post is published either way and is read on view and at the next tick
      log.warn('early metrics read not queued', {
        job: 'metrics_early_read',
        postId,
        delaySeconds: delay,
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }
  }
}
