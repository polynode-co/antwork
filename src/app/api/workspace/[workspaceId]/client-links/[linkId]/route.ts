import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { clientLinkUrlFor, revokeClientLink } from '@/lib/client-links/client-links';
import { clientLinkRefusal } from '@/lib/client-links/http';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ workspaceId: string; linkId: string }> };

/**
 * GET /api/workspace/[workspaceId]/client-links/[linkId]: the link's URL
 * again, for "Copy link". The link is unchanged, so a copy never breaks the
 * one the client already has. 200: { url }; 410 `expired`.
 */
export async function GET(request: NextRequest, props: Params) {
  let userId: string | undefined;
  const { workspaceId, linkId } = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const result = await clientLinkUrlFor(workspaceId, userId, linkId);
    if (!result.ok) return clientLinkRefusal(result.code);
    return NextResponse.json({ url: result.url });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.client_links.url', {
      body: { error: 'Failed to read the client link.' },
      distinctId: userId,
      workspaceId,
    });
  }
}

/**
 * DELETE /api/workspace/[workspaceId]/client-links/[linkId]: revoke the
 * link. It stops working at once. Owners and admins, on Agency.
 */
export async function DELETE(request: NextRequest, props: Params) {
  let userId: string | undefined;
  const { workspaceId, linkId } = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const result = await revokeClientLink(workspaceId, userId, linkId);
    if (!result.ok) return clientLinkRefusal(result.code);
    await captureServer(userId, EVENTS.CLIENT_LINK_REVOKED, { workspace_id: workspaceId, client_link_id: linkId });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.client_links.revoke', {
      body: { error: 'Failed to revoke the client link.' },
      distinctId: userId,
      workspaceId,
    });
  }
}
