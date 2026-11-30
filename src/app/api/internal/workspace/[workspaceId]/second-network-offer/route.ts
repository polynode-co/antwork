import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { secondNetworkOffer } from '@/lib/posts/second-network-offer';
import { secondNetworkEventProps } from '@/lib/posts/second-network-offer-shared';

const MAX_IDS = 25;

/**
 * POST /api/internal/workspace/[workspaceId]/second-network-offer
 *
 * Called by the agent service (OIDC auth) when MCP `publish_post` lands the
 * workspace's first published posts: the second-network offer
 * (`second-network-offer.ts`, #3626) for the actor, whose flag it reads. The
 * agent puts it in the result's `nextStep`, so an offer answered here is
 * shown: `second_network_offer_shown` is captured here, surface mcp.
 *
 * Body: { actorId, postIds }
 * 200:  { offer: SecondNetworkOffer | null, variant: string | null }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let actorId: string | undefined;
  try {
    const body = (await request.json()) as { actorId?: unknown; postIds?: unknown };
    const postIds = Array.isArray(body.postIds)
      ? body.postIds.filter((id): id is string => typeof id === 'string' && !!id).slice(0, MAX_IDS)
      : [];
    if (typeof body.actorId !== 'string' || !body.actorId || postIds.length === 0) {
      // error-reporting: log-only — the agent sent no actor or no published posts; a 400 it logs.
      return NextResponse.json(
        { error: 'invalid_arguments', message: 'actorId and postIds are required.' },
        { status: 400 }
      );
    }
    actorId = body.actorId;
    if (!(await isWorkspaceMember(actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    const answer = await secondNetworkOffer(getAdminDb(), workspaceId, postIds, actorId);
    if (answer.offer) {
      await captureServer(
        actorId,
        EVENTS.SECOND_NETWORK_OFFER_SHOWN,
        { ...secondNetworkEventProps(answer.offer), workspace_id: workspaceId },
        undefined,
        { surface: 'mcp' }
      );
    }
    return NextResponse.json(answer);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.second_network_offer', {
      body: { error: 'Failed to read the offer.' },
      distinctId: actorId,
      workspaceId,
    });
  }
}
