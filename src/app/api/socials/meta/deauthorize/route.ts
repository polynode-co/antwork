import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { releaseMetaUserConnections } from '@/lib/meta/release-meta-user-connections';
import { metaAppSecrets, readSignedRequest } from '@/lib/meta/signed-request';

/**
 * Meta's deauthorize (Threads: uninstall) callback.
 *
 * When someone removes Antwork from their Facebook, Instagram or Threads
 * account, Meta POSTs a form with a `signed_request` naming their app-scoped
 * user id. Removing the app is not a request to delete: their connections are
 * disconnected, as if they had done it in Antwork, and nothing is deleted. The
 * deletion callback is `../data-deletion`.
 */

export const dynamic = 'force-dynamic';

async function signedRequestFrom(request: NextRequest): Promise<string> {
  try {
    const value = (await request.formData()).get('signed_request');
    return typeof value === 'string' ? value : '';
  } catch {
    // error-reporting: log-only — a body that is not a form carries no signed_request; answered 400 below.
    return '';
  }
}

export async function POST(request: NextRequest) {
  try {
    const signedRequest = await signedRequestFrom(request);
    if (!signedRequest) {
      return NextResponse.json({ error: 'Missing signed_request' }, { status: 400 });
    }

    const secrets = metaAppSecrets();
    if (secrets.length === 0) {
      throw new Error('No Meta app secret is configured; a deauthorize callback cannot be verified');
    }

    const parsed = readSignedRequest(signedRequest, secrets);
    if (!parsed) {
      return NextResponse.json({ error: 'Invalid signed_request' }, { status: 400 });
    }

    await releaseMetaUserConnections(parsed.userId);
    return NextResponse.json({ success: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.meta.deauthorize', {
      body: { error: 'Failed to process deauthorize callback' },
    });
  }
}
