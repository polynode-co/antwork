import type { User } from 'firebase/auth';
import { apiResponseError } from '@/lib/client-failure';
import type { PaidPlan } from './entitlements';

/**
 * Open Stripe Checkout for Pro or Business, or switch a paying user's plan
 * in place. Navigates away on success; throws an `ApiResponseError` the caller
 * can show.
 */
export async function startProCheckout(
  user: User,
  plan: PaidPlan,
  interval: 'month' | 'year',
  returnPath?: string,
  promo?: string | null
): Promise<void> {
  const token = await user.getIdToken();
  const response = await fetch('/api/billing/pro/checkout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ plan, interval, returnPath, ...(promo ? { promo } : {}) }),
  });
  if (!response.ok) throw await apiResponseError(response, 'Could not open checkout');
  const { url } = (await response.json()) as { url: string };
  window.location.assign(url);
}
