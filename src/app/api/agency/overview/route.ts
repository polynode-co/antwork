import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { agencyAccess, agencyOverview } from '@/lib/agency/all-clients';
import { agencyRefusal } from '@/lib/agency/refusal';

export const dynamic = 'force-dynamic';

/**
 * GET /api/agency/overview — the all-clients view's header, tiles and tab
 * counts (Agency): every workspace the caller owns or administers whose
 * owner has the `allClients` feature.
 *
 * 200: `AgencyOverview`. 403 `all_clients_require_agency` for an owner
 * without the plan (the page sends them to `/billing`), 404 for anyone with
 * no workspace of their own to upgrade (an editor).
 */
export async function GET(request: NextRequest) {
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const access = await agencyAccess(userId);
    if (!access.ok) return agencyRefusal(access.reason);
    return NextResponse.json(await agencyOverview(access.workspaces));
  } catch (error) {
    return serverErrorResponse(error, 'api.agency.overview', {
      body: { error: 'Failed to load your clients.' },
      distinctId: userId,
    });
  }
}
