import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { deleteMetaUserData } from '@/lib/meta/delete-meta-user-data';
import { metaAppSecrets, readSignedRequest } from '@/lib/meta/signed-request';

/**
 * Meta's data deletion callback.
 *
 * When someone removes Antwork from their Facebook, Instagram or Threads
 * account and asks for their data to be deleted, Meta POSTs a form with a
 * `signed_request` naming their app-scoped user id. Meta sends it to the
 * public `/data-deletion-request` address; `proxy.ts` hands a POST there to
 * this route, and a GET still shows the page.
 *
 * The answer Meta expects is `{ url, confirmation_code }`: where the person
 * can see the request's status, and the code that names it.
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
      throw new Error('No Meta app secret is configured; a deletion callback cannot be verified');
    }

    const parsed = readSignedRequest(signedRequest, secrets);
    if (!parsed) {
      return NextResponse.json({ error: 'Invalid signed_request' }, { status: 400 });
    }

    const { confirmationCode } = await deleteMetaUserData(parsed.userId);
    const appUrl = process.env.APP_URL || 'https://antwork.io';
    return NextResponse.json({
      url: `${appUrl}/data-deletion-status?id=${confirmationCode}`,
      confirmation_code: confirmationCode,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.meta.data_deletion', {
      body: { error: 'Failed to process deletion request' },
    });
  }
}
