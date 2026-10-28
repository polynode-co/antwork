import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { createClientLink, listClientLinks } from '@/lib/client-links/client-links';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { clientLinkRefusal } from '@/lib/client-links/http';

export const dynamic = 'force-dynamic';

/**
 * GET /api/workspace/[workspaceId]/client-links: the workspace's client
 * links (not revoked), for settings. Owners and admins, on Agency (402
 * `client_links_require_agency` otherwise). 200: { links }.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const result = await listClientLinks(workspaceId, userId);
    if (!result.ok) return clientLinkRefusal(result.code);
    return NextResponse.json({ links: result.links });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.client_links.list', {
      body: { error: 'Failed to load client links.' },
      distinctId: userId,
      workspaceId,
    });
  }
}

/**
 * POST /api/workspace/[workspaceId]/client-links: a new link for one client.
 * Body: { clientName, clientEmail?, scopes?: ('review'|'connect'|'report')[], locale? }.
 * 201: { link, url }. The URL is the link; settings copies it again later
 * through `GET …/client-links/[linkId]`.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const body = (await request.json().catch(() => {
      // error-reporting: log-only — a malformed body reads as empty and is refused below
      return {};
    })) as { clientName?: unknown; clientEmail?: unknown; scopes?: unknown; locale?: unknown };
    const result = await createClientLink({
      workspaceId,
      actorId: userId,
      clientName: body.clientName,
      clientEmail: body.clientEmail,
      scopes: body.scopes,
      locale: body.locale === 'es' ? 'es' : 'en',
    });
    if (!result.ok) return clientLinkRefusal(result.code);

    await captureServer(userId, EVENTS.CLIENT_LINK_CREATED, {
      workspace_id: workspaceId,
      client_link_id: result.link.id,
      scopes: result.link.scopes,
      has_email: !!result.link.clientEmail,
    });
    return NextResponse.json({ link: result.link, url: result.url }, { status: 201 });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.client_links.create', {
      body: { error: 'Failed to create the client link.' },
      distinctId: userId,
      workspaceId,
    });
  }
}
