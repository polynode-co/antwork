import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { createWorkspaceForUser } from '@/lib/workspace-provisioning';
import { isSignupHeldError } from '@/lib/signup-gate';
import { workspaceNameTooLong } from '@/lib/workspace-name-limit';
import { isWorkspaceLimitError } from '@/lib/billing/team-limits';
import { limitReply } from '@/lib/billing/limit-reply';
import { addOffer, userOffer } from '@/lib/billing/refusal-offer';

const workspaceReply = (limit: number) => limitReply('workspaces', { limit });

/**
 * POST /api/internal/user/[userId]/workspace
 *
 * Internal endpoint called by the agent service (OIDC auth) to create a
 * workspace — either the account's first, at the OAuth token exchange, or a
 * named one the `create_workspace` MCP tool asked for.
 *
 * It exists so the agent stops writing workspace documents itself. The Python
 * side had its own `create_workspace`, and the two writes agreed only for as
 * long as somebody remembered to change both; the same reasoning that put post
 * quota and performance behind internal endpoints rather than mirroring
 * `PLAN_LIMITS` into Python.
 *
 * `provision: true` is the idempotent first-workspace path — an account that
 * already owns one gets that one back, `adopted: true`.
 *
 * A named create is refused with a machine code the tool words for the model
 * (`InternalRefusal` on the agent side), never a bare error it would retry:
 * 400 `name_required` / `workspace_name_too_long`, 403 `account_under_review`, 402 `workspace_limit` (with `userMessage`).
 */
export async function POST(request: NextRequest, props: { params: Promise<{ userId: string }> }) {
  const params = await props.params;

  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let provision = false;
  try {
    // error-reporting: log-only — an unparseable body means no name and no
    // provision flag, which the check below answers with the same 400.
    const body = await request.json().catch(() => ({}));
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : null;
    provision = body.provision === true;
    if (!name && !provision) {
      return NextResponse.json({ error: 'name_required', message: 'A workspace name is required' }, { status: 400 });
    }
    const tooLong = workspaceNameTooLong(name);
    if (tooLong) {
      return NextResponse.json({ error: tooLong.code, message: tooLong.error }, { status: 400 });
    }

    const result = await createWorkspaceForUser({
      userId: params.userId,
      name,
      website: typeof body.website === 'string' ? body.website : null,
      provision,
    });

    return NextResponse.json(result);
  } catch (error) {
    // Held by the signup gate. The provision call sits on the OAuth token
    // exchange, which must succeed and must not file an `$exception` for an
    // expected outcome, so it gets a 200 with no workspace; the agent logs it
    // as provisioned-nothing. A named create (the `create_workspace` tool) is
    // a real refusal.
    // error-reporting: log-only — the plan's workspace limit, an expected refusal
    if (isWorkspaceLimitError(error)) {
      return NextResponse.json(
        addOffer({
          error: 'workspace_limit',
          message: `${workspaceReply(error.limit).instruction} The plan includes ${error.limit} workspace${error.limit === 1 ? '' : 's'}; Pro and Business have unlimited workspaces.`,
          userMessage: workspaceReply(error.limit).userMessage,
          upgradeUrl: workspaceReply(error.limit).upgradeUrl,
        }, await userOffer(params.userId)),
        { status: 402 }
      );
    }
    if (isSignupHeldError(error)) {
      return provision
        ? NextResponse.json({ held: true, workspaceId: null, adopted: false })
        : NextResponse.json(
            {
              error: 'account_under_review',
              message: 'This account is being reviewed and cannot create a workspace yet.',
            },
            { status: 403 }
          );
    }
    return serverErrorResponse(error, 'api.internal.workspace_create', {
      distinctId: params.userId,
      body: { error: 'Failed to create workspace' },
    });
  }
}
