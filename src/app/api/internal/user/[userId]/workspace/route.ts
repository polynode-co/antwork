import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { createWorkspaceForUser } from '@/lib/workspace-provisioning';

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
 */
export async function POST(request: NextRequest, props: { params: Promise<{ userId: string }> }) {
  const params = await props.params;

  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    // error-reporting: log-only — an unparseable body means no name and no
    // provision flag, which the check below answers with the same 400.
    const body = await request.json().catch(() => ({}));
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : null;
    const provision = body.provision === true;
    if (!name && !provision) {
      return NextResponse.json({ error: 'A workspace name is required' }, { status: 400 });
    }

    const result = await createWorkspaceForUser({
      userId: params.userId,
      name,
      website: typeof body.website === 'string' ? body.website : null,
      provision,
    });

    return NextResponse.json(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.workspace_create', {
      distinctId: params.userId,
      body: { error: 'Failed to create workspace' },
    });
  }
}
