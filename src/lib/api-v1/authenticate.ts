import type { NextRequest, NextResponse } from 'next/server';
import { verifySubscriptionAccess } from '@/lib/api-auth';
import { verifyApiKey } from '@/lib/api-keys/verify';
import { hasScope, type ApiKeyPrincipal, type ApiKeyScope } from '@/lib/api-keys/types';
import { apiError } from './errors';
import { noteApiV1Principal } from './request-context';
import { isOAuthGrantLive } from './oauth-grant';
import { looksLikeAccessToken, verifyOAuthAccessToken } from './oauth-token';
import { burstLimitMessage, checkApiRateLimit, rateLimitHeaders, type RateLimitVerdict } from './rate-limit';

/**
 * The one guard every `/api/v1/*` route goes through.
 *
 * Deliberately shaped as a sibling of `verifyAuthAndSubscription` in
 * `src/lib/api-auth.ts` — key in place of Firebase ID token, the same
 * subscription check, the same "returns a response on failure" contract — so
 * the two read as the same idea applied to two credential classes rather than
 * as two competing auth systems.
 *
 * The subscription check is reused rather than reimplemented on purpose. A
 * lapsed card must close the API door exactly as it closes the app door; a
 * second implementation is how those two drift apart and one of them keeps
 * serving a customer who stopped paying.
 */

export type ApiV1Principal = ApiKeyPrincipal

export type ApiV1Auth =
  | { ok: true; principal: ApiV1Principal; rateLimit: RateLimitVerdict }
  | { ok: false; response: NextResponse };

function bearer(request: NextRequest): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  // Case-insensitive scheme: `Bearer`, `bearer` and `BEARER` are all the same
  // token to every HTTP client, and rejecting two of them is a support ticket.
  const match = /^bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export async function authenticateApiV1(
  request: NextRequest,
  options?: { scope?: ApiKeyScope },
): Promise<ApiV1Auth> {
  const token = bearer(request);

  // A partner app's OAuth access token instead of a key. Same checks
  // after this point: scope, subscription, rate limit.
  if (looksLikeAccessToken(token)) {
    const oauth = verifyOAuthAccessToken(token);
    // A revoked grant's token is refused at once, not when its hour is up.
    if (!oauth.ok || (oauth.grant && !(await isOAuthGrantLive(oauth.grant)))) {
      return {
        ok: false,
        response: apiError(401, 'authentication_error', 'access_token_invalid', 'Invalid or expired access token.'),
      };
    }
    return authorize(oauth.principal, options);
  }

  const verification = await verifyApiKey(token);

  if (!verification.ok) {
    // Every failure answers 401 with the same envelope, and a bad secret is
    // reported as `unknown` so a near-miss cannot be told from a wrong ID.
    //
    // Revocation is the one deliberate exception: it answers `api_key_revoked`
    // and says so. It therefore confirms the ID existed — acceptable because
    // the ID half is public by design (it is what names the key in settings),
    // and because the alternative is an integrator staring at "Invalid API
    // key." for a key they are holding and can see. Stripe draws the line in
    // the same place.
    const message =
      verification.reason === 'missing'
        ? 'No API key provided. Send it as `Authorization: Bearer ak_...`.'
        : verification.reason === 'revoked'
          ? 'This API key has been revoked.'
          : 'Invalid API key.';

    return {
      ok: false,
      response: apiError(401, 'authentication_error', `api_key_${verification.reason}`, message),
    };
  }

  return authorize(verification.principal, options);
}

async function authorize(
  principal: ApiV1Principal,
  options?: { scope?: ApiKeyScope },
): Promise<ApiV1Auth> {
  // Attribute the request before any refusal below, so a 403 or 429 is
  // counted against the key that earned it.
  noteApiV1Principal(principal);

  if (options?.scope && !hasScope(principal.scopes, options.scope)) {
    return {
      ok: false,
      response: apiError(
        403,
        'permission_error',
        'insufficient_scope',
        principal.oauthClientId
          ? `This connection was not granted the \`${options.scope}\` scope.`
          : `This API key does not have the \`${options.scope}\` scope.`,
      ),
    };
  }

  const subscription = await verifySubscriptionAccess(principal.ownerId);
  if (!subscription.hasAccess) {
    return {
      ok: false,
      response: apiError(
        403,
        'permission_error',
        'subscription_inactive',
        'The account behind this API key does not have an active subscription.',
      ),
    };
  }

  // Last, between "who are you" and "go ahead", because a request refused for
  // a bad key or a dead subscription did no work and should not count against
  // the caller's budget.
  const verdict = await checkApiRateLimit(principal.keyId);
  if (!verdict.allowed) {
    return {
      ok: false,
      response: apiError(
        429,
        'rate_limit_error',
        verdict.scope === 'burst' ? 'rate_limit_burst' : 'rate_limit_daily',
        verdict.scope === 'burst'
          ? burstLimitMessage(verdict)
          :`Daily request limit reached. This key allows ${verdict.limit} per day, resetting at ${verdict.resetAt.toISOString()}.`,
        undefined,
        rateLimitHeaders(verdict),
      ),
    };
  }

  return { ok: true, principal, rateLimit: verdict };
}
