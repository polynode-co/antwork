import { getAdminDb } from '@/lib/firebase-admin';
import { ownerHasWebhooks } from '@/lib/billing/analytics-access';
import { buildWebhookEvent, enqueueWebhookEvent } from '@/lib/webhooks/emit';
import { WEBHOOK_ENDPOINTS_COLLECTION, type WebhookEndpointDoc } from '@/lib/webhooks/types';
import { isYouTubePlatform } from '@/lib/api-v1/youtube-off-api';
import { accountPlatforms } from './describe';
import type { RoutineDoc } from './routines';

/**
 * A routine whose trigger is `webhook`: at its due time, `routine.due` goes to
 * every active endpoint of the workspace subscribed to it, through the
 * ordinary webhooks queue (signed, retried, recorded in the deliveries log).
 *
 * Read fresh rather than through `emit.ts`'s one-minute cache: this runs once
 * per due time, and an endpoint added a moment ago must get it.
 *
 * `accountIds` leaves YouTube channels out, the same rule as the REST API. The
 * event still goes when that empties the list: the routine is due either way.
 */
export async function emitRoutineDueWebhook(input: {
  routineId: string;
  doc: RoutineDoc;
  dueAt: number;
}): Promise<{ queued: number; reason: string }> {
  const { doc } = input;
  if (!(await ownerHasWebhooks(doc.ownerId))) return { queued: 0, reason: 'requires_upgrade' };
  const snap = await getAdminDb()
    .collection(WEBHOOK_ENDPOINTS_COLLECTION)
    .where('workspaceId', '==', doc.workspaceId)
    .where('status', '==', 'active')
    .get();
  const targets = snap.docs.filter((d) => ((d.data() as WebhookEndpointDoc).events ?? []).includes('routine.due')).map((d) => d.id);
  if (targets.length === 0) return { queued: 0, reason: 'no_endpoints' };
  const platforms = await accountPlatforms(doc.accountIds ?? []);
  const event = buildWebhookEvent('routine.due', doc.workspaceId, {
    routine: {
      object: 'routine',
      id: input.routineId,
      name: doc.name,
      brief: doc.brief,
      accountIds: (doc.accountIds ?? []).filter((id) => !isYouTubePlatform(platforms.get(id))),
      mode: doc.mode,
      maxPostsPerRun: doc.maxPostsPerRun,
    },
    dueAt: new Date(input.dueAt).toISOString(),
  });
  const queued = await enqueueWebhookEvent(targets, event);
  return { queued, reason: queued ? 'queued' : 'enqueue_failed' };
}
