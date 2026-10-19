import { Timestamp } from 'firebase-admin/firestore';
import { reportServerError } from '@/lib/server-error-reporting';
import { trialEnd } from './entitlements';

/**
 * Write the trial's end onto a `plans` user who does not carry one yet.
 *
 * Every new sign-up starts on a 14-day Pro trial. Until this runs, the server
 * derives the end from the document's `createTime`; once it has, the date is
 * on the document for everything that reads it without a `createTime` (the
 * daily-cap tier, the browser, the MCP service). Fail-soft: the derivation
 * still answers if the write does not land.
 */
export async function stampPlansTrial(
  ref: FirebaseFirestore.DocumentReference,
  data: FirebaseFirestore.DocumentData | undefined,
  createdAtMs: number | null
): Promise<void> {
  if (!data || data.proTrialEndsAt || createdAtMs === null) return;
  const end = trialEnd(data, createdAtMs);
  if (end === null) return;
  try {
    await ref.update({ proTrialEndsAt: Timestamp.fromMillis(end) });
  } catch (error) {
    await reportServerError(error, 'billing.stamp_plans_trial', { distinctId: ref.id });
  }
}
