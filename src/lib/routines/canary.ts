import { timingSafeEqual } from 'node:crypto';
import { getAdminDb } from '@/lib/firebase-admin';
import { log } from '@/lib/log';
import { isInternalUser } from '@/lib/server-analytics';
import { signWebhook } from '@/lib/webhooks/sign';
import { openWebhookSecret } from '@/lib/webhooks/secret';
import { WEBHOOK_ENDPOINTS_COLLECTION, type WebhookEndpointDoc } from '@/lib/webhooks/types';
import { openRoutineRun, ROUTINES_COLLECTION, type RoutineDoc } from './routines';

/**
 * The Autopilot canary (#2619): an internal routine with a `webhook` trigger,
 * every 6 hours, whose endpoint is this app's own `/api/routines/canary`.
 *
 * At each due time the real machinery runs: the Cloud Task fires, the claim
 * transaction records the run, `routine.due` goes out on the webhooks queue,
 * signed. This receiver then does what a user's AI does when it starts a run,
 * `openRoutineRun`, so the run ends `ran` exactly as a real one would. If any
 * step breaks, the run ends `fire_failed` or `no_callback` (an alert on
 * `routine_run_failed` with `internal: true`), and the `routine_canary_ran`
 * line below stops arriving (an absence alert). Both live in the infrastructure repository.
 * `terraform/app/monitoring.tf`.
 *
 * Only an internal account's routine is accepted, and only with a valid
 * signature from one of that workspace's endpoints aimed at this path, so the
 * URL being public does not let anyone mark a run as started.
 */

export const CANARY_PATH = '/api/routines/canary';
/** Standard Webhooks' replay window. */
const TOLERANCE_S = 5 * 60;
export const CANARY_CLIENT = 'antwork-canary';

export type CanaryResult =
  | { status: 200; outcome: 'ran'; routineId: string }
  | { status: 200; outcome: 'ignored'; reason: string }
  | { status: 400 | 401 | 404; outcome: 'refused'; reason: string };

function sameSignature(header: string, expected: string): boolean {
  // The header may list several space-separated signatures (key rotation).
  return header.split(' ').some((candidate) => {
    const a = Buffer.from(candidate);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

export async function receiveCanary(input: {
  body: string;
  headers: { id: string | null; timestamp: string | null; signature: string | null };
  now?: number;
}): Promise<CanaryResult> {
  const now = input.now ?? Date.now();
  const { id, timestamp, signature } = input.headers;
  if (!id || !timestamp || !signature) return { status: 401, outcome: 'refused', reason: 'unsigned' };
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > TOLERANCE_S) return { status: 401, outcome: 'refused', reason: 'stale' };

  let event: { type?: unknown; workspaceId?: unknown; data?: { routine?: { id?: unknown }; dueAt?: unknown } };
  try {
    event = JSON.parse(input.body);
  } catch {
    // error-reporting: log-only — an unparseable body is the sender's, refused below.
    return { status: 400, outcome: 'refused', reason: 'invalid_body' };
  }
  // A test "ping" from the Webhooks page is answered without doing anything.
  if (event.type !== 'routine.due') return { status: 200, outcome: 'ignored', reason: String(event.type ?? 'unknown') };
  const routineId = typeof event.data?.routine?.id === 'string' ? event.data.routine.id : '';
  const workspaceId = typeof event.workspaceId === 'string' ? event.workspaceId : '';
  if (!routineId || !workspaceId) return { status: 400, outcome: 'refused', reason: 'invalid_body' };

  const db = getAdminDb();
  const snap = await db.collection(ROUTINES_COLLECTION).doc(routineId).get();
  const doc = snap.exists ? (snap.data() as RoutineDoc) : null;
  if (!doc || doc.workspaceId !== workspaceId || !(await isInternalUser(doc.ownerId))) {
    return { status: 404, outcome: 'refused', reason: 'not_canary' };
  }

  const endpoints = await db
    .collection(WEBHOOK_ENDPOINTS_COLLECTION)
    .where('workspaceId', '==', workspaceId)
    .where('status', '==', 'active')
    .get();
  const signed = endpoints.docs.some((e) => {
    const endpoint = e.data() as WebhookEndpointDoc;
    let path = '';
    try {
      path = new URL(endpoint.url).pathname;
    } catch {
      // error-reporting: log-only — a stored URL that does not parse is simply not this endpoint.
      return false;
    }
    if (path !== CANARY_PATH) return false;
    const secret = openWebhookSecret(endpoint.secretSealed);
    return !!secret && sameSignature(signature, signWebhook(secret, id, ts, input.body));
  });
  if (!signed) return { status: 401, outcome: 'refused', reason: 'bad_signature' };

  const opened = await openRoutineRun({ routineId, workspaceId, actorId: doc.ownerId, client: CANARY_CLIENT, now });
  if (!opened.ok) return { status: 200, outcome: 'ignored', reason: opened.code };

  const dueAt = typeof event.data?.dueAt === 'string' ? Date.parse(event.data.dueAt) : NaN;
  log.info('routine canary ran', {
    event: 'routine_canary_ran',
    scope: 'routines.canary',
    routineId,
    workspaceId,
    // Due time to here: the Cloud Task's delay plus the webhook queue's.
    lagMs: Number.isFinite(dueAt) ? now - dueAt : null,
  });
  return { status: 200, outcome: 'ran', routineId };
}
