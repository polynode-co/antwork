import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { revokeApiKey } from '@/lib/api-keys/mint';
import { clearApiKeyCache } from '@/lib/api-keys/verify';

/**
 * Revoke one key.
 *
 * Soft: the row survives so a leaked-key incident stays auditable. A key that
 * belongs to someone else answers 404 rather than 403, because the alternative
 * confirms the ID exists to whoever guessed it.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ keyId: string }> },
) {
  try {
    const auth = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (auth instanceof NextResponse) return auth;

    const { keyId } = await params;
    const revoked = await revokeApiKey(auth.userId, keyId);

    if (!revoked) {
      return NextResponse.json({ error: 'API key not found' }, { status: 404 });
    }

    // Drops this instance's verification cache so the revocation is immediate
    // here. Other instances still honour the key for up to their cache TTL —
    // documented in `verify.ts`, and the reason that TTL is 60 seconds rather
    // than something more comfortable.
    clearApiKeyCache();

    return NextResponse.json({ keyId, revoked: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.api_keys.revoke', {
      body: { error: 'Failed to revoke API key' },
    });
  }
}
