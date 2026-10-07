import { headers } from 'next/headers';
import { OAuth2Client } from 'google-auth-library';

/**
 * Shared verifier for machine-to-machine (M2M) requests reaching this service:
 *   - Cloud Scheduler  -> /api/cron/*            (cloud_scheduler SA)
 *   - Cloud Tasks      -> /api/posts/{publish,delete}/{platform}  (app SA)
 *   - Agent service    -> /api/internal/*        (agent SA)
 *
 * All three callers attach a Google-signed OIDC identity token in the
 * Authorization header. We verify the token signature/expiry against Google's
 * public certs and require the `email` claim to be one of our trusted service
 * accounts (OIDC_ALLOWED_SA_EMAILS).
 *
 * Why email-allowlist and not `aud` pinning: a Google-signed OIDC token's
 * `email` claim is set by Google to the minting service account and cannot be
 * forged without that SA's private credentials, so signature + email match is a
 * sound authentication. We deliberately do NOT pin `aud` because it legitimately
 * varies per caller (Scheduler uses the run base URL, Tasks uses the full task
 * URL, the agent uses NEXTJS_INTERNAL_URL).
 *
 * Behind IAP (dev since 2026-10-07) the caller's token never arrives: IAP
 * authenticates the request with it and strips the Authorization header, then
 * forwards its own signed assertion instead. So with no bearer token we fall
 * back to `x-goog-iap-jwt-assertion`, verified against IAP's keys and this
 * service's IAP audience (IAP_JWT_AUDIENCE, set by terraform only where IAP is
 * on), and hold its `email` to the same allowlist. Humans IAP lets in carry
 * the same header, and the allowlist is what keeps them off these routes.
 */

const oauthClient = new OAuth2Client();

function allowedServiceAccounts(): string[] {
  return (process.env.OIDC_ALLOWED_SA_EMAILS || '')
    .split(',')
    .map((email) => email.trim())
    .filter(Boolean);
}

/**
 * Verify the request carries a valid OIDC token from a trusted service account.
 * @returns the verified caller SA email, or null if the request is not authorized.
 */
export async function verifyGoogleOidcRequest(): Promise<string | null> {
  const requestHeaders = await headers();
  const authHeader = requestHeaders.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return verifyIapAssertion(requestHeaders.get('x-goog-iap-jwt-assertion'));
  }
  const token = authHeader.slice('Bearer '.length).trim();

  // Local development: the agent service sends the sentinel token `local-dev`
  // (agent-service/app/mcp/nextjs_client.py) because there is no metadata
  // server to mint a real one from.
  //
  // This used to key on NODE_ENV alone, described as unreachable in deployed
  // environments because Cloud Run runs with NODE_ENV === 'production'. That is
  // true, but it is true because of one `ENV NODE_ENV production` line in the
  // Dockerfile — a claim about a variable we set ourselves, guarding routes
  // that mint Cloud Tasks and commit posts. And they are reachable: antwork.io
  // routes wholesale to this service through the shared load balancer, so
  // `POST https://antwork.io/api/internal/...` arrives here from anywhere on
  // the internet, with this function as the only thing in front of it.
  //
  // K_SERVICE is injected by Cloud Run into every container it starts and is
  // set by nothing in this repo, so its absence is a positive statement about
  // the runtime rather than a restatement of our own build config. Both signals
  // must agree before the sentinel is honoured; either one regressing alone now
  // fails closed.
  const runsOnCloudRun = Boolean(process.env.K_SERVICE);
  if (!runsOnCloudRun && process.env.NODE_ENV !== 'production') {
    return 'local-dev';
  }

  const allowed = allowedServiceAccounts();
  if (allowed.length === 0) {
    // Fail closed: without an allowlist we cannot authenticate the caller.
    console.error(
      '[oidc-auth] OIDC_ALLOWED_SA_EMAILS is not configured; rejecting M2M request.'
    );
    return null;
  }

  try {
    const ticket = await oauthClient.verifyIdToken({ idToken: token });
    const payload = ticket.getPayload();
    const email = payload?.email;
    if (!payload || !email || payload.email_verified !== true) return null;
    if (!allowed.includes(email)) {
      console.warn(`[oidc-auth] Rejected OIDC token from non-allowlisted SA: ${email}`);
      return null;
    }
    return email;
  } catch (error) {
    // error-reporting: log-only — an invalid or unrefreshable token is a product
    // outcome — the account is flagged for reconnection, not a defect here
    console.error('[oidc-auth] OIDC token verification failed:', error);
    return null;
  }
}

const IAP_ISSUER = 'https://cloud.google.com/iap';

async function verifyIapAssertion(assertion: string | null): Promise<string | null> {
  const audience = process.env.IAP_JWT_AUDIENCE;
  if (!assertion || !audience) return null;

  const allowed = allowedServiceAccounts();
  if (allowed.length === 0) {
    console.error(
      '[oidc-auth] OIDC_ALLOWED_SA_EMAILS is not configured; rejecting M2M request.'
    );
    return null;
  }

  try {
    const { pubkeys } = await oauthClient.getIapPublicKeysAsync();
    const ticket = await oauthClient.verifySignedJwtWithCertsAsync(
      assertion,
      pubkeys,
      audience,
      [IAP_ISSUER]
    );
    const email = ticket.getPayload()?.email;
    if (!email || !allowed.includes(email)) {
      console.warn(`[oidc-auth] Rejected IAP assertion for non-allowlisted caller: ${email}`);
      return null;
    }
    return email;
  } catch (error) {
    // error-reporting: log-only — a forged or expired assertion is a refused
    // request, not a defect in our code
    console.error('[oidc-auth] IAP assertion verification failed:', error);
    return null;
  }
}
