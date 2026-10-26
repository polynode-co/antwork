import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { verifySubscriptionAccess } from '@/lib/api-auth';
import { countDailyCalls } from '@/lib/api-v1/rate-limit';

/** The most calls one report may carry: one agent instance's 30-second window at its 600/min limiter, with room. */
const MAX_CALLS_PER_REPORT = 1_000;

/**
 * POST /api/internal/api-keys/[keyId]/usage
 *
 * The REST API's policy for a key, for the same key on `/mcp`. Called by the
 * agent service (OIDC auth) from `app/mcp/api_key_policy.py`, with
 * `{ ownerId, calls }`: the calls one instance admitted since its last report.
 *
 * It runs the two checks `authenticateApiV1` runs after the key itself, in the
 * same order and from the same functions, so the policy lives in one place:
 *
 *   1. the owner's subscription (`verifySubscriptionAccess`): a lapsed card
 *      closes the MCP door exactly as it closes the REST one;
 *   2. the `api_usage` daily count and ceiling (`countDailyCalls`): one budget
 *      per key, whichever door the calls came through.
 *
 * Refusals are answers, not errors: a 200 with `allowed: false` and the code
 * the REST API would return. A refused report counts nothing.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ keyId: string }> }) {
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { keyId } = await props.params;

  try {
    // error-reporting: log-only — an unparseable body is answered by the 400 below.
    const body = (await request.json().catch(() => null)) as { ownerId?: unknown; calls?: unknown } | null;
    const ownerId = typeof body?.ownerId === 'string' ? body.ownerId : '';
    const calls = typeof body?.calls === 'number' ? body.calls : NaN;
    if (!/^[0-9a-f]{16}$/.test(keyId) || !ownerId || !Number.isInteger(calls) || calls < 1 || calls > MAX_CALLS_PER_REPORT) {
      return NextResponse.json({ error: 'invalid_request', message: 'Expected { ownerId, calls } for a key id.' }, { status: 400 });
    }

    const subscription = await verifySubscriptionAccess(ownerId);
    if (!subscription.hasAccess) {
      return NextResponse.json({
        allowed: false,
        code: 'subscription_inactive',
        message: 'The account behind this API key does not have an active subscription.',
      });
    }

    const verdict = await countDailyCalls(keyId, calls);
    if (!verdict.allowed) {
      return NextResponse.json({
        allowed: false,
        code: 'rate_limit_daily',
        message: `Daily request limit reached. This key allows ${verdict.limit} per day, resetting at ${verdict.resetAt.toISOString()}.`,
        retryAfterSeconds: verdict.retryAfterSeconds,
      });
    }

    return NextResponse.json({ allowed: true, limit: verdict.limit, remaining: verdict.remaining });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.api_key_usage', {
      body: { error: 'Failed to record API key usage' },
    });
  }
}
