import type { User } from 'firebase/auth';
import { apiResponseError } from '@/lib/client-failure';
import type { PaidPlan } from './entitlements';

/**
 * Start the account's no-card trial on `plan`, or move a running trial to it
 * (same end date). Throws an `ApiResponseError`; `code: 'trial_used'` means
 * the plan is bought at checkout instead.
 */
export async function startPlanTrial(
  user: User,
  plan: PaidPlan
): Promise<{ started: boolean; trialPlan: PaidPlan; trialEndsAt: string }> {
  const response = await fetch('/api/billing/trial', {
    method: 'POST',
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ plan }),
  });
  if (!response.ok) throw await apiResponseError(response, 'Could not start the trial');
  return (await response.json()) as { started: boolean; trialPlan: PaidPlan; trialEndsAt: string };
}
