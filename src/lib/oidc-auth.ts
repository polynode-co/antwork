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
  const authHeader = (await headers()).get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();

  // Local development: the agent service and manual calls send a sentinel token.
  // This branch is never reached in deployed environments — Cloud Run always
  // runs the production server with NODE_ENV === 'production'.
  if (process.env.NODE_ENV !== 'production') {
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
