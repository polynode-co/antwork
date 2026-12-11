import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { clientActor } from './actor';
import { resolveClientLinkToken } from './client-links';
import { CLIENT_LINK_HEADER } from './picker-headers';

/**
 * Who is answering an account picker (`/api/socials/{linkedin,facebook,youtube}/{accounts,select}`):
 * a signed-in member (their uid, from the Firebase ID token), or a client
 * whose connect started from their client link (`client:<linkId>`, from the
 * link token in {@link CLIENT_LINK_HEADER}, which must still have the
 * `connect` scope). The routes then require the picker session's `actorId`
 * to equal it, which the callback wrote from the same signed state, so a
 * client can only answer a picker their own link started.
 */
export async function pickerActorOrRespond(request: NextRequest): Promise<string | NextResponse> {
  const token = request.headers.get(CLIENT_LINK_HEADER);
  if (token) {
    const link = await resolveClientLinkToken(token, 'connect');
    if (!link) return NextResponse.json({ error: 'This client link no longer works', code: 'client_link_invalid' }, { status: 403 });
    return clientActor(link.id);
  }
  const auth = await verifyAuthOrRespond(request, { checkRevoked: true });
  return auth instanceof NextResponse ? auth : auth.userId;
}
