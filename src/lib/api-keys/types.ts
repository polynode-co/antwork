/**
 * API keys — the credential a server uses, alongside the OAuth grants an agent
 * uses.
 *
 * Antwork shipped without any, deliberately: the MCP server issues no key and
 * there is no UI that could, because every token is bound to a user who
 * approved it in a browser. That stays true, and the marketing claim stays
 * true, *scoped to MCP*. What changes is that a server-side integration has no
 * browser to put a consent screen in front of, so it gets a different credential
 * class rather than a weakened version of the same one.
 *
 * The two share a scope vocabulary on purpose (`read` / `write` / `publish` /
 * `media`, mirroring `agent-service/app/mcp/auth.py`). One product, one set of
 * words for what a caller is allowed to do; a second vocabulary would mean
 * every permission question had to be asked twice.
 */

export const API_KEYS_COLLECTION = 'api_keys';

/** Mirrors the MCP server's scopes. Each implies `read`. */
export const API_KEY_SCOPES = ['read', 'write', 'publish', 'media'] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/**
 * Which scopes a granted scope carries with it.
 *
 * Kept identical to `_SCOPE_IMPLIES` in `agent-service/app/mcp/auth.py`:
 * anything that can write, publish or attach media can obviously read, and
 * making callers request `read` alongside `write` is a papercut that produces
 * no security.
 */
const SCOPE_IMPLIES: Record<ApiKeyScope, readonly ApiKeyScope[]> = {
  read: [],
  write: ['read'],
  publish: ['read'],
  media: ['read'],
};

export function isApiKeyScope(value: unknown): value is ApiKeyScope {
  return typeof value === 'string' && (API_KEY_SCOPES as readonly string[]).includes(value);
}

/** Does this granted set satisfy `required`, directly or by implication? */
export function hasScope(granted: readonly ApiKeyScope[], required: ApiKeyScope): boolean {
  return granted.some(scope => scope === required || SCOPE_IMPLIES[scope]?.includes(required));
}

/** The stored document. The plaintext key is never one of these fields. */
export interface ApiKeyRecord {
  /** Doc ID and the public half of the token. */
  keyId: string;
  ownerId: string;
  name: string;
  /** sha256 of the secret half, hex. */
  hash: string;
  scopes: ApiKeyScope[];
  createdAt: Date;
  /** Approximate — see the write throttle in `verify.ts`. */
  lastUsedAt?: Date;
  revokedAt?: Date;
}

/** What a verified key authorises. Shaped to sit where an `AuthResult` would. */
export interface ApiKeyPrincipal {
  keyId: string;
  ownerId: string;
  scopes: ApiKeyScope[];
  /**
   * Set when the caller is a partner app holding an OAuth access token rather
   * than a key (`src/lib/api-v1/oauth-token.ts`); `keyId` then names the grant.
   */
  oauthClientId?: string;
}

/** Everything that can go wrong before a request is even looked at. */
export type ApiKeyFailure =
  | 'missing'
  | 'malformed'
  | 'unknown'
  | 'revoked';

export type ApiKeyVerification =
  | { ok: true; principal: ApiKeyPrincipal }
  | { ok: false; reason: ApiKeyFailure };

/**
 * `ak_<keyId>_<secret>`.
 *
 * There is no `live` / `test` segment. One briefly existed and was removed:
 * the prefix promised a sandbox that for a while did not exist at all, and
 * once it did the extra concept bought less than it cost. A segment that can
 * only ever hold one value is worse than none. If test keys come back they
 * come back as a real feature and the format changes with them, which is
 * affordable because keys are rotatable credentials.
 *
 * Parsed by regex rather than by splitting on `_`, because the secret is
 * base64url and so contains `_` and `-` of its own. The fixed-width hex keyId
 * is what makes the split unambiguous.
 */
export const API_KEY_PATTERN = /^ak_([0-9a-f]{16})_([A-Za-z0-9_-]{43})$/;

export interface ParsedApiKey {
  keyId: string;
  secret: string;
}

export function parseApiKey(token: string | null | undefined): ParsedApiKey | null {
  if (!token) return null;
  const match = API_KEY_PATTERN.exec(token.trim());
  if (!match) return null;
  return { keyId: match[1], secret: match[2] };
}
