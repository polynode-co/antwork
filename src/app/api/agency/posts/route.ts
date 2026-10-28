import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { agencyAccess, agencyPosts, isAgencyTab, POSTS_PER_TAB } from '@/lib/agency/all-clients';
import { agencyRefusal } from '@/lib/agency/refusal';

export const dynamic = 'force-dynamic';

/**
 * GET /api/agency/posts?status=pending_approval|scheduled|failed|published&workspaceId=
 *
 * One tab of the all-clients queue (Agency), across every workspace the
 * caller runs on the plan, or one of them with `workspaceId`. At most
 * `POSTS_PER_TAB` rows, read 30 workspaces per query.
 *
 * 200: { posts: AgencyPost[], limit }. 400 `invalid_status`; 403 / 404 as
 * `GET /api/agency/overview`, and 404 for a `workspaceId` outside the view.
 */
export async function GET(request: NextRequest) {
  let userId: string | undefined;
  const status = request.nextUrl.searchParams.get('status');
  const workspaceId = request.nextUrl.searchParams.get('workspaceId');
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    if (!isAgencyTab(status)) {
      return NextResponse.json(
        { error: '`status` must be pending_approval, scheduled, failed or published.', code: 'invalid_status' },
        { status: 400 }
      );
    }

    const access = await agencyAccess(userId);
    if (!access.ok) return agencyRefusal(access.reason);

    const allowed = access.workspaces.map((w) => w.id);
    if (workspaceId && !allowed.includes(workspaceId)) return agencyRefusal('not_found');

    const posts = await agencyPosts(workspaceId ? [workspaceId] : allowed, status);
    return NextResponse.json({ posts, limit: POSTS_PER_TAB });
  } catch (error) {
    return serverErrorResponse(error, 'api.agency.posts', {
      body: { error: 'Failed to load the queue.' },
      distinctId: userId,
      tab: status,
    });
  }
}
