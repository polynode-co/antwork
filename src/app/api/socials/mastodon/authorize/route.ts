import { NextRequest, NextResponse } from 'next/server';
import { signConnectState, verifyConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectFailed, reportSocialCallbackError } from '@/lib/social-connect-analytics';
import { SsrfError } from '@/lib/ssrf-safe-fetch';
import { MastodonApiError, assertMastodonOrigin, normalizeInstance, readInstance } from '@/lib/platforms/mastodon/api';
import { buildAuthorizeUrl, getOrRegisterApp, newPkcePair, supportsPkce } from '@/lib/platforms/mastodon/oauth';

export const dynamic = 'force-dynamic';

/**
 * The Mastodon server form (`/connect/mastodon/server`) posts the signed
 * connect state and a server name here; the answer is that server's consent
 * screen to send the browser to.
 *
 * In order: the name is normalised to an https origin and refused if it is an
 * IP, a private name or resolves to a private address; `/api/v2/instance`
 * proves it is a Mastodon server and gives its post limit; Antwork's client
 * on that server is read from the cache or registered (`getOrRegisterApp`);
 * and a new state is signed carrying the server, the client id, the limit
 * and, when the server takes PKCE, the verifier. The callback trusts only
 * that state.
 *
 * Answers JSON, not redirects, because the form posts with `fetch` and shows
 * a wrong server name inline.
 */

interface StateClaims {
  userId: string;
  workspaceId: string;
  onboarding?: boolean;
  reauthAccountId?: string | null;
}

type FailureCode =
  | 'invalid_request'
  | 'state_expired'
  | 'invalid_instance'
  | 'instance_not_allowed'
  | 'not_mastodon'
  | 'registration_refused'
  | 'rate_limited'
  | 'connection_failed';

function refuse(code: FailureCode, status: number) {
  return NextResponse.json({ ok: false, code }, { status });
}

export async function POST(request: NextRequest) {
  let body: { state?: unknown; instance?: unknown };
  try {
    body = await request.json();
  } catch {
    // error-reporting: log-only — a malformed request body is the client's
    // refusal, answered below
    return refuse('invalid_request', 400);
  }

  const claims = verifyConnectState<StateClaims>(typeof body.state === 'string' ? body.state : null);
  if (!claims?.userId || !claims.workspaceId) return refuse('state_expired', 401);
  const { userId, workspaceId } = claims;

  const fail = async (code: FailureCode, status: number) => {
    await captureSocialConnectFailed({ userId, workspaceId, platform: 'mastodon', reason: code });
    return refuse(code, status);
  };

  const normalized = normalizeInstance(typeof body.instance === 'string' ? body.instance : '');
  if (!normalized) return fail('invalid_instance', 400);

  let origin: string;
  let maxCharacters: number;
  try {
    origin = await assertMastodonOrigin(normalized);
    maxCharacters = (await readInstance(origin)).maxCharacters;
  } catch (error) {
    // error-reporting: log-only — a server name that does not resolve, is
    // private, or is not Mastodon is the user's answer to correct, counted as
    // `social_connect_failed`
    if (error instanceof SsrfError) return fail('instance_not_allowed', 400);
    if (error instanceof MastodonApiError && error.status === 429) return fail('rate_limited', 429);
    if (error instanceof MastodonApiError) return fail('not_mastodon', 400);
    const code = (error as { code?: string }).code;
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return fail('invalid_instance', 400);
    console.warn('[mastodon] instance read failed:', error instanceof Error ? error.message : error);
    return fail('connection_failed', 502);
  }

  let clientId: string;
  let redirectUri: string;
  try {
    const app = await getOrRegisterApp(origin);
    clientId = app.clientId;
    redirectUri = app.redirectUri;
  } catch (error) {
    // A server refusing app registrations (some do, or rate-limit them) is
    // the server's policy, counted. Anything else is ours to look at.
    if (error instanceof MastodonApiError) {
      if (error.status === 429) return fail('rate_limited', 429);
      console.warn('[mastodon] app registration refused:', error.message);
      return fail('registration_refused', 502);
    }
    await reportSocialCallbackError({ error, platform: 'mastodon', stage: 'callback', userId, workspaceId });
    return fail('connection_failed', 500);
  }

  const pkce = (await supportsPkce(origin)) ? newPkcePair() : null;
  const state = signConnectState({
    userId,
    workspaceId,
    timestamp: Date.now(),
    onboarding: !!claims.onboarding,
    reauthAccountId: claims.reauthAccountId ?? null,
    instance: origin,
    clientId,
    maxCharacters,
    ...(pkce ? { v: pkce.verifier } : {}),
  });
  if (!state) return refuse('connection_failed', 500);

  return NextResponse.json({
    ok: true,
    redirectTo: buildAuthorizeUrl({ origin, clientId, redirectUri, state, codeChallenge: pkce?.challenge }),
  });
}
