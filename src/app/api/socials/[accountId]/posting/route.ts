import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { parsePostingSettings } from '@/lib/posts/posting-settings';
import { updateAccountPosting } from '@/lib/posts/posting-settings-store';

/**
 * GET / PATCH /api/socials/[accountId]/posting?workspaceId=…
 *
 * The Connections page's posting schedule for one account: the owner's daily
 * maximum, minimum gap and weekly slots (`posting` on the account). The
 * browser cannot read `social_accounts`, so it reads them here. PATCH body:
 * { workspaceId, posting }, through `updateAccountPosting`, the write MCP
 * `update_workspace(account_posting=)` and PATCH /api/v1/accounts/{id} share.
 *
 * 200: { accountId, posting, workspaceTimezone }
 */
export async function GET(request: NextRequest, props: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await props.params;
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) return authResult;
    const workspaceId = new URL(request.url).searchParams.get('workspaceId');
    if (!workspaceId) return NextResponse.json({ error: 'Missing workspaceId' }, { status: 400 });
    const db = getAdminDb();
    const account = (await db.collection('social_accounts').doc(accountId).get()).data();
    if (!account || account.workspaceId !== workspaceId || !(await isWorkspaceMember(authResult.userId, workspaceId))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
    const workspace = (await db.collection('workspaces').doc(workspaceId).get()).data();
    const tz = workspace?.settings?.defaultPostingSchedule?.timezone;
    return NextResponse.json({
      accountId,
      posting: parsePostingSettings(account.posting),
      workspaceTimezone: typeof tz === 'string' && tz ? tz : null,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.account_posting_read', {
      body: { error: 'Failed to read the posting schedule' },
    });
  }
}

export async function PATCH(request: NextRequest, props: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await props.params;
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) return authResult;
    const body = (await request
      .json()
      // error-reporting: log-only — an unparseable body from the browser is answered by the 400 below.
      .catch(() => null)) as { workspaceId?: unknown; posting?: unknown } | null;
    if (!body || typeof body.workspaceId !== 'string' || !body.workspaceId || !('posting' in body)) {
      return NextResponse.json({ error: 'invalid_arguments', message: 'workspaceId and posting are required.' }, { status: 400 });
    }
    const outcome = await updateAccountPosting({
      workspaceId: body.workspaceId,
      accountId,
      actorId: authResult.userId,
      posting: body.posting,
    });
    if (!outcome.ok) return NextResponse.json({ error: outcome.code, message: outcome.message }, { status: outcome.status });
    return NextResponse.json({ accountId, posting: outcome.posting });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.account_posting', {
      body: { error: 'Failed to save the posting schedule' },
    });
  }
}
