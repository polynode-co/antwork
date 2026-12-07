import { getAdminDb } from '@/lib/firebase-admin';
import { isPayingForAccounts, type AccountAllowance } from './account-allowance';
import { resolveBillingModel } from './billing-model';
import { hasPaidPro, lifetimeCodesOf, publicPlanId, resolvePlanEntitlements } from './entitlements';

/**
 * The billing person properties every billing and connect event sets, for any
 * model: `billing_model`, `billable_accounts`, `is_paying`, and on the Free/Pro
 * plans `plan_tier` (free, trial, pro, comped, lifetime), and on a lifetime
 * plan `plan_source = appsumo`.
 *
 * `is_paying` means money changes hands: an account subscription past the
 * allowance under per-account pricing, a live Pro subscription under plans.
 * A trial or a comp is never paying.
 */
export async function billingPersonProperties(
  userId: string,
  billableAccounts: number,
  allowance: AccountAllowance
): Promise<Record<string, unknown>> {
  try {
    const snap = await getAdminDb().collection('users').doc(userId).get();
    const data = snap.data();
    const createdAtMs = snap.createTime ? snap.createTime.toMillis() : null;
    const model = resolveBillingModel(data?.billingModel, createdAtMs);
    if (model === 'plans') {
      const entitlements = resolvePlanEntitlements(data, Date.now(), createdAtMs);
      return {
        billing_model: 'plans',
        // A comp at a plan counts as comped, not as that plan's payers; a
        // lifetime plan (AppSumo codes, #2878) as `lifetime`.
        plan_tier: entitlements.lifetime ? 'lifetime' : entitlements.comped ? 'comped' : entitlements.tier,
        billable_accounts: billableAccounts,
        is_paying: hasPaidPro(data),
        // So lifetime users split out of every funnel.
        ...(entitlements.lifetime
          ? { plan_source: 'appsumo', lifetime_plan: publicPlanId(entitlements.tier), lifetime_codes: lifetimeCodesOf(data) }
          : {}),
      };
    }
  } catch {
    // error-reporting: log-only — analytics properties; the per-account
    // answer below is what every user had before the plans existed.
  }
  return {
    billing_model: 'usage',
    billable_accounts: billableAccounts,
    is_paying: isPayingForAccounts(billableAccounts, allowance),
  };
}
