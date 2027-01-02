import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyConnectState } from '@/lib/socials/oauth-state';

/**
 * One token exchange per authorization code, however often its callback is
 * requested.
 *
 * The same callback URL can arrive twice within milliseconds (a phone browser
 * and another client following the same redirect). Each delivery used to send
 * the code to the provider. A code is good once, and a provider may also revoke
 * the token it already issued when it sees the code again (RFC 6749, 4.1.2), so
 * both deliveries could fail. `findSiblingConnect` only helps a delivery that
 * arrives after the first has stored something.
 *
 * So the first delivery claims the code + state pair with a Firestore
 * `create()`, which only one request can win, and runs the callback. Any other
 * waits for that outcome and redirects to the same place, because it may be the
 * one the person is looking at. A retry has a new state and a new code, so it
 * never meets an old claim.
 *
 * Claims live in `oauth_sessions` for its TTL on `expiresAtTimestamp`. They
 * carry no `platform`, `userId` or `workspaceId`, so no session query returns
 * them and the pickers refuse them.
 */
const CLAIM_TTL_MS = 10 * 60 * 1000;
const POLL_MS = 400;
/** Longer than a callback normally takes, profile and pictures included. */
export const DUPLICATE_WAIT_MS = 20_000;

/** Firestore's ALREADY_EXISTS, the answer `create()` gives for an id that is taken. */
const ALREADY_EXISTS = 6;

type ClaimRef = FirebaseFirestore.DocumentReference;

function claimRef(platform: string, state: string, code: string): ClaimRef {
  // Hashed: the code is a credential until it is redeemed.
  const key = createHash('sha256').update(JSON.stringify([platform, state, code])).digest('hex');
  return getAdminDb().collection('oauth_sessions').doc(`callback_${key}`);
}

/** `unavailable` when Firestore could not say; the callback then runs unguarded. */
async function claim(ref: () => ClaimRef): Promise<'first' | 'duplicate' | 'unavailable'> {
  try {
    await ref().create({
      kind: 'callback_claim',
      createdAt: Timestamp.now(),
      expiresAtTimestamp: Timestamp.fromMillis(Date.now() + CLAIM_TTL_MS),
    });
    return 'first';
  } catch (error) {
    // error-reporting: log-only — a taken id is the guard working, and any
    // other failure leaves the callback as it was without the guard.
    if ((error as { code?: unknown })?.code === ALREADY_EXISTS) return 'duplicate';
    console.error('[callback-once] claim failed', error);
    return 'unavailable';
  }
}

async function settle(write: () => Promise<unknown>): Promise<void> {
  try {
    await write();
  } catch (error) {
    // error-reporting: log-only — the first delivery has its answer either
    // way; a duplicate falls back to the "already being set up" notice.
    console.error('[callback-once] settle failed', error);
  }
}

/** Where the first delivery sent its browser, or null if it did not say in time. */
async function firstOutcome(ref: ClaimRef): Promise<string | null> {
  const deadline = Date.now() + DUPLICATE_WAIT_MS;
  try {
    for (;;) {
      const snap = await ref.get();
      // Gone: the first delivery threw and released it.
      if (!snap.exists) return null;
      const data = snap.data();
      if (data?.done) return typeof data.redirect === 'string' ? data.redirect : null;
      if (Date.now() >= deadline) return null;
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  } catch (error) {
    // error-reporting: log-only — the caller falls back to the notice.
    console.error('[callback-once] outcome read failed', error);
    return null;
  }
}

/** Wrap an OAuth callback that redeems a one-time `code`. */
export function oncePerCode<R extends Response>(
  platform: string,
  handler: (request: NextRequest) => Promise<R>
): (request: NextRequest) => Promise<R | NextResponse> {
  return async (request) => {
    const { searchParams } = new URL(request.url);
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    // Only a state we signed claims anything; the handler refuses the rest.
    const claims = code && state ? verifyConnectState<{ workspaceId?: string }>(state) : null;
    if (!code || !state || !claims?.workspaceId) return handler(request);

    const ref = () => claimRef(platform, state, code);
    const verdict = await claim(ref);
    if (verdict === 'unavailable') return handler(request);

    if (verdict === 'duplicate') {
      const redirect = await firstOutcome(ref());
      console.log(
        JSON.stringify({
          severity: 'INFO',
          message: `${platform} duplicate callback not exchanged again`,
          platform,
          followed_first: redirect !== null,
        })
      );
      return NextResponse.redirect(
        redirect ?? `${process.env.APP_URL}/workspace/${claims.workspaceId}/connections?notice=connect_duplicate`
      );
    }

    let response: R;
    try {
      response = await handler(request);
    } catch (error) {
      await settle(() => ref().delete());
      throw error;
    }
    await settle(() => ref().update({ done: true, redirect: response.headers.get('location') }));
    return response;
  };
}
