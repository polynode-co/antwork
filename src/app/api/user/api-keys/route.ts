import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { listApiKeys, mintApiKey } from '@/lib/api-keys/mint';
import { API_KEY_SCOPES, isApiKeyScope, type ApiKeyScope } from '@/lib/api-keys/types';

/**
 * Issue and list API keys for the signed-in user.
 *
 * Firebase auth, not an API key: a credential cannot be its own issuer. And
 * deliberately NOT gated on an active subscription, unlike the routes a key
 * goes on to call — someone whose card just failed still has to be able to
 * list and revoke their keys, and locking them out of that during a billing
 * problem is how a lapsed account becomes a leaked one.
 */

const MAX_NAME_LENGTH = 60;

/** Full access unless the caller narrows it, the way a Stripe secret key works. */
const DEFAULT_SCOPES: ApiKeyScope[] = [...API_KEY_SCOPES];

export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (auth instanceof NextResponse) return auth;

    const keys = await listApiKeys(auth.userId);

    return NextResponse.json({
      keys: keys.map(key => ({
        keyId: key.keyId,
        name: key.name,
        scopes: key.scopes,
        createdAt: key.createdAt.toISOString(),
        lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
        revokedAt: key.revokedAt?.toISOString() ?? null,
        // The displayable stub. Never the secret half, which was hashed at
        // mint time and is not recoverable from anywhere.
        prefix: `ak_${key.keyId}`,
      })),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.api_keys.list', {
      body: { error: 'Failed to list API keys' },
    });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (auth instanceof NextResponse) return auth;

    const body = await request
      .json()
      // error-reporting: log-only — a body that will not parse is the caller's
      // mistake, answered by the 400 below. Nothing here failed.
      .catch(() => ({}));
    const name = typeof body?.name === 'string' ? body.name.trim() : '';

    if (!name) {
      return NextResponse.json({ error: 'A name is required' }, { status: 400 });
    }
    if (name.length > MAX_NAME_LENGTH) {
      return NextResponse.json(
        { error: `Name must be ${MAX_NAME_LENGTH} characters or fewer` },
        { status: 400 },
      );
    }

    let scopes = DEFAULT_SCOPES;
    if (body?.scopes !== undefined) {
      if (!Array.isArray(body.scopes) || body.scopes.length === 0 || !body.scopes.every(isApiKeyScope)) {
        return NextResponse.json(
          { error: `scopes must be a non-empty array of: ${API_KEY_SCOPES.join(', ')}` },
          { status: 400 },
        );
      }
      scopes = Array.from(new Set(body.scopes as ApiKeyScope[]));
    }

    const minted = await mintApiKey({ ownerId: auth.userId, name, scopes });

    // No name or token: the name is free text, and nothing here needs it.
    await captureServer(auth.userId, EVENTS.API_KEY_CREATED, { scopes });

    return NextResponse.json(
      {
        keyId: minted.keyId,
        name,
        scopes,
        createdAt: minted.record.createdAt.toISOString(),
        // The only time this is ever readable. Only the hash was stored, so
        // there is no endpoint that could return it again.
        token: minted.token,
      },
      { status: 201 },
    );
  } catch (error) {
    return serverErrorResponse(error, 'api.user.api_keys.create', {
      body: { error: 'Failed to create API key' },
    });
  }
}
