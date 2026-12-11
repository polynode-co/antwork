import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { billingOffNotFound } from '@/lib/billing/billing-off-route';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { parsePaidPlan } from '@/lib/billing/entitlements';
import { chooseTrialPlan } from '@/lib/billing/choose-trial';

const REFUSALS = {
  not_on_plans: 'These plans are not available on this account',
  trial_used: 'This account has already had its trial',
  not_eligible: 'This account already has a plan',
} as const;

/**
 * Try a paid plan without a card. Body: `{ plan: 'builder' | 'business' |
 * 'scale' | 'agency' }`. Starts the account's one trial, or, inside it, moves
 * the trial to that plan with the same end date (`chooseTrialPlan`). Answers
 * `{ started, trialPlan, trialEndsAt }`, or a 409 whose `code` says why not
 * (`trial_used`: the browser goes to checkout instead).
 */
export async function POST(request: NextRequest) {
  const off = billingOffNotFound();
  if (off) return off;
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const body = (await request.json().catch(
      // error-reporting: log-only — a missing body is refused below as no plan.
      () => null
    )) as { plan?: unknown } | null;
    // `pro` is Pro's public id; `builder` is still accepted.
    const plan = parsePaidPlan(body?.plan);
    if (!plan) {
      return NextResponse.json({ error: 'Choose a paid plan to try', code: 'invalid_plan' }, { status: 400 });
    }

    const result = await chooseTrialPlan(userId, plan);
    if (!result.ok) {
      return NextResponse.json({ error: REFUSALS[result.reason], code: result.reason }, { status: 409 });
    }
    return NextResponse.json({
      started: result.started,
      trialPlan: result.trialPlan,
      trialEndsAt: new Date(result.trialEndsAt).toISOString(),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.billing.trial', { distinctId: userId });
  }
}
