import { createHmac, timingSafeEqual } from 'node:crypto';
import { isApiKeyScope, type ApiKeyPrincipal } from '@/lib/api-keys/types';

/**
 * OAuth access tokens on `/api/v1`, for partner apps that sign users in rather
 * than ask them to paste a key (some app platforms only do OAuth).
 *
 * The tokens are the ones the agent service's OAuth server already mints for
 * MCP (`agent-service/app/oauth/jwt_utils.py`: HS256 over `OAUTH_JWT_SECRET`,
 * one hour). There is no second authorization server: one consent screen,
 * one grant store, one revocation path. The signature is checked here; the
 * grant the token names (`grant`) is checked live by the caller
 * (`isOAuthGrantLive`), so revocation does not wait for the hour.
 *
 * Only clients named in `API_V1_OAUTH_CLIENT_IDS` are accepted. A token an AI
 * client got for MCP stays an MCP token; the REST API opening to every MCP
 * grant would be a decision of its own, not a side effect of this one.
 */

/**
 * OAuth client ids (`oauth_clients` doc ids) whose tokens `/api/v1` accepts:
 * `API_V1_OAUTH_CLIENT_IDS`, comma-separated, set on the app service. Each is
 * a confidential client registered by hand (`client_secret_hash`, the agent
 * service's `_authenticate_client`). Unset, no OAuth token is accepted here.
 */
export function apiV1OAuthClients(raw: string | undefined = process.env.API_V1_OAUTH_CLIENT_IDS): ReadonlySet<string> {
  return new Set(
    (raw ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

export type OAuthTokenVerification =
  /** `grant` is null only for a token minted before tokens named one. */
  | { ok: true; principal: ApiKeyPrincipal; grant: string | null }
  | { ok: false };

/** Tokens minted before `rt` existed lived five minutes and carry no grant. */
const LEGACY_TTL_SECONDS = 300;

/** A JWT has three dot-separated parts; an Antwork key starts with `ak_`. */
export function looksLikeAccessToken(token: string | null): token is string {
  return !!token && !token.startsWith('ak_') && token.split('.').length === 3;
}

function b64urlDecode(value: string): Buffer {
  return Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

export function verifyOAuthAccessToken(
  token: string,
  options: { secret?: string; now?: number } = {},
): OAuthTokenVerification {
  const secret = options.secret ?? process.env.OAUTH_JWT_SECRET;
  // Unset until the service is given the secret (the infrastructure repo); every
  // token is refused rather than accepted on a blank key.
  if (!secret) return { ok: false };

  const [header, payload, signature] = token.split('.');
  if (!header || !payload || !signature) return { ok: false };

  const expected = createHmac('sha256', secret).update(`${header}.${payload}`).digest();
  const given = b64urlDecode(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false };

  let claims: {
    alg?: string;
    sub?: unknown;
    scope?: unknown;
    client_id?: unknown;
    exp?: unknown;
    iat?: unknown;
    rt?: unknown;
  };
  try {
    const head = JSON.parse(b64urlDecode(header).toString('utf8')) as { alg?: string };
    if (head.alg !== 'HS256') return { ok: false };
    claims = JSON.parse(b64urlDecode(payload).toString('utf8'));
  } catch {
    // error-reporting: log-only — the token is caller input; a bad one is a 401.
    return { ok: false };
  }

  const now = options.now ?? Date.now() / 1000;
  if (typeof claims.exp !== 'number' || claims.exp < now) return { ok: false };
  if (typeof claims.sub !== 'string' || !claims.sub) return { ok: false };
  const grant = typeof claims.rt === 'string' && claims.rt ? claims.rt : null;
  // One without a grant that claims a longer life than the old tokens had was
  // not minted by us.
  if (!grant && !(typeof claims.iat === 'number' && claims.exp - claims.iat <= LEGACY_TTL_SECONDS)) {
    return { ok: false };
  }
  if (typeof claims.client_id !== 'string' || !apiV1OAuthClients().has(claims.client_id)) {
    return { ok: false };
  }

  const scopes = (typeof claims.scope === 'string' ? claims.scope.split(/\s+/) : []).filter(isApiKeyScope);

  return {
    ok: true,
    principal: {
      // Not an `api_keys` doc id: it names the grant for rate limits and
      // analytics, one budget per person per partner app.
      keyId: `oauth_${claims.client_id}_${claims.sub}`,
      ownerId: claims.sub,
      scopes,
      oauthClientId: claims.client_id,
    },
    grant,
  };
}
