import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { createWorkspaceForUser } from '@/lib/workspace-provisioning';
import { isSignupHeldError } from '@/lib/signup-gate';
import { callerIp } from '@/lib/rate-limit';
import { workspaceNameTooLong } from '@/lib/workspace-name-limit';
import { isWorkspaceLimitError, upgradeUrl } from '@/lib/billing/team-limits';

/**
 * POST /api/workspaces
 *
 * Creates a workspace for the authenticated user. No plan caps how many they
 * may have — see `PLAN_LIMITS` in `lib/plan-limits.ts` for why.
 *
 * The write itself lives in `lib/workspace-provisioning.ts`, shared with the
 * internal route the agent service calls, so a workspace has one shape however
 * it was born. `provision: true` marks the onboarding call and takes the
 * default name; the sidebar's "Create workspace" omits the flag and must name
 * the workspace itself.
 *
 * Deliberately not gated on an active subscription: this runs during onboarding,
 * before `activate-free-plan`, so requiring one would deadlock a new account.
 */
export async function POST(request: NextRequest) {
  const auth = await verifyAuthOrRespond(request);
  if (auth instanceof NextResponse) return auth;
  const userId = auth.userId;

  try {
    // error-reporting: log-only — an unparseable body is answered by the
    // required-name check below, which is the same 400 either way.
    const body = await request.json().catch(() => ({}));
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : null;
    const provision = body.provision === true;
    if (!name && !provision) {
      return NextResponse.json({ error: 'A workspace name is required' }, { status: 400 });
    }
    const tooLong = workspaceNameTooLong(name);
    if (tooLong) {
      return NextResponse.json(tooLong, { status: 400 });
    }

    const result = await createWorkspaceForUser({
      userId,
      name,
      website: typeof body.website === 'string' ? body.website : null,
      settings: typeof body.settings === 'object' ? body.settings : null,
      provision,
      ip: callerIp(request.headers),
    });

    return NextResponse.json(result);
  } catch (error) {
    // The signup gate held a new account: an expected outcome, already
    // recorded as `signup_held`. The onboarding page shows a review notice.
    if (isSignupHeldError(error)) {
      return NextResponse.json({ error: 'Your account is being reviewed', code: 'SIGNUP_HELD' }, { status: 403 });
    }
    // error-reporting: log-only — the plan's workspace limit, an expected refusal
    if (isWorkspaceLimitError(error)) {
      return NextResponse.json(
        { error: 'Your plan includes one workspace', code: 'WORKSPACE_LIMIT', limit: error.limit, upgradeUrl: upgradeUrl() },
        { status: 402 }
      );
    }
    return serverErrorResponse(error, 'api.workspaces.create', {
      distinctId: userId,
      body: { error: 'Failed to create workspace' },
    });
  }
}
