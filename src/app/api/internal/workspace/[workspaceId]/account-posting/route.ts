import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { updateAccountPosting } from '@/lib/posts/posting-settings-store';

/**
 * POST /api/internal/workspace/[workspaceId]/account-posting
 *
 * MCP `update_workspace(account_posting={account_id: {...}})`: one account's
 * posting rules through `updateAccountPosting`, the write the web and
 * PATCH /api/v1/accounts/{id} share.
 *
 * Body: { actorId, accountId, posting }
 * 200:  { accountId, platform, posting }
 * 4xx:  { error: <code>, message } — `account_not_found`, `role_forbidden`,
 *       `invalid_posting_settings`, `invalid_arguments`.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as { actorId?: unknown; accountId?: unknown; posting?: unknown };
    if (typeof body.actorId !== 'string' || !body.actorId || typeof body.accountId !== 'string' || !body.accountId) {
      // error-reporting: log-only — the agent sent no actor or account id: invalid_arguments, nothing written.
      return NextResponse.json({ error: 'invalid_arguments', message: 'actorId and accountId are required.' }, { status: 400 });
    }
    const outcome = await updateAccountPosting({
      workspaceId,
      accountId: body.accountId,
      actorId: body.actorId,
      posting: body.posting,
    });
    if (!outcome.ok) return NextResponse.json({ error: outcome.code, message: outcome.message }, { status: outcome.status });
    return NextResponse.json({ accountId: outcome.accountId, platform: outcome.platform, posting: outcome.posting });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.account_posting', {
      body: { error: 'Failed to save the posting settings.' },
      workspaceId,
    });
  }
}
