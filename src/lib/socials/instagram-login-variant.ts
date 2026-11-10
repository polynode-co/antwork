import { getAdminDb } from '@/lib/firebase-admin';
import { getPostHogServerClient } from '@/lib/posthog-server-client';
import { signConnectState, verifyConnectState } from '@/lib/socials/oauth-state';
import { isInstagramUnifiedTester } from '@/lib/socials/instagram-unified-login';
import { INSTAGRAM_LOGIN_VIA_PARAM, type InstagramLoginType, type InstagramLoginVariantSource } from '@/lib/socials/instagram-login-type';

/**
 * Which flow a Connect Instagram takes: Instagram Login or Unified Login
 * (`instagram-unified-login.ts`), split 50/50 for NEW connections by the
 * PostHog flag below. The flag is the switch: 0% sends everyone to Instagram
 * Login, 100% launches Unified Login, and there is no constant in code.
 *
 * In order:
 * 1. a client link's connect is never split (Instagram Login);
 * 2. an explicit opt-in (`loginVia=unified`, `INSTAGRAM_LOGIN_VIA_PARAM`)
 *    gets Unified Login, a reconnect of an Instagram Login account included:
 *    it is the one way such an account moves, and the Unified callback lands
 *    it on its existing doc (`pickUnifiedTargetDoc`), so posts carry over;
 *    The opposite, `loginVia=instagram`, gets Instagram Login for anyone who
 *    does not want Facebook's screen (it asks for a Meta Business portfolio;
 *    a user whose portfolio has ad restrictions was stuck on it, 2026-11-10);
 * 3. a Unified Login tester always gets Unified Login;
 * 4. a reconnect keeps the account's flow: `loginType: 'unified_login'`
 *    reconnects through Unified Login, anything else through Instagram Login;
 * 5. a plain connect in a workspace that already holds an Instagram account
 *    keeps that account's flow, because both callbacks land a returning
 *    account on its existing doc and would rewrite its `loginType`;
 * 6. otherwise the flag, for distinct_id = the Firebase uid, which is what
 *    the browser identifies people as (`auth-context.tsx`), so the arm is per
 *    person and stable across web and MCP links.
 *
 * Any failure (flag timeout, no PostHog key, Firestore error) is Instagram
 * Login, the flow everyone had before.
 */
export const INSTAGRAM_UNIFIED_FLAG_KEY = 'instagram-unified-login';

/** The connect is a redirect the user is waiting on; past this, Instagram Login. */
export const INSTAGRAM_UNIFIED_FLAG_TIMEOUT_MS = 1500;

export interface InstagramLoginDecision {
  variant: InstagramLoginType;
  source: InstagramLoginVariantSource;
}

/**
 * The flag for this person: true or false, or null when it could not be
 * evaluated (no client, timeout, error, flag missing from the answer).
 * Reading it fires PostHog's `$feature_flag_called`, the experiment exposure.
 */
export async function evaluateInstagramUnifiedFlag(distinctId: string): Promise<boolean | null> {
  const client = getPostHogServerClient();
  if (!client) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), INSTAGRAM_UNIFIED_FLAG_TIMEOUT_MS);
  });
  try {
    const evaluation = client
      .evaluateFlags(distinctId, { flagKeys: [INSTAGRAM_UNIFIED_FLAG_KEY] })
      .then((flags) => {
        const value = flags.getFlag(INSTAGRAM_UNIFIED_FLAG_KEY);
        return value === undefined ? null : value !== false;
      });
    return await Promise.race([evaluation, timeout]);
  } catch (error) {
    // error-reporting: log-only — the connect falls back to Instagram Login,
    // the flow everyone had before the split
    console.warn('[instagram login variant] flag evaluation failed:', error instanceof Error ? error.message : error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type AccountDoc = { workspaceId?: unknown; platform?: unknown; loginType?: unknown };

const flowOf = (doc: AccountDoc): InstagramLoginType => (doc.loginType === 'unified_login' ? 'unified' : 'instagram');

export async function instagramLoginVariant(
  userId: string | null | undefined,
  options: {
    workspaceId: string;
    clientLinkId?: string | null;
    isReconnect?: boolean;
    /** The doc id of the account being reconnected, when the reconnect named one. */
    reauthAccountId?: string | null;
    /** The user asked for Unified Login (`wantsUnifiedOptIn`). */
    optIn?: boolean;
    /** The user asked for Instagram's own login (`wantsInstagramLogin`). */
    optOut?: boolean;
  },
): Promise<InstagramLoginDecision> {
  if (options.clientLinkId || !userId || userId.startsWith('client:')) {
    return { variant: 'instagram', source: 'client_link' };
  }
  if (options.optIn) return { variant: 'unified', source: 'opt_in' };
  if (options.optOut) return { variant: 'instagram', source: 'opt_out' };
  if (isInstagramUnifiedTester(userId)) return { variant: 'unified', source: 'tester' };

  try {
    const db = getAdminDb();
    if (options.isReconnect) {
      if (!options.reauthAccountId) return { variant: 'instagram', source: 'reconnect' };
      const snap = await db.collection('social_accounts').doc(String(options.reauthAccountId)).get();
      const data = (snap.exists ? snap.data() : undefined) as AccountDoc | undefined;
      const ours = data && data.workspaceId === options.workspaceId && data.platform === 'instagram';
      return { variant: ours ? flowOf(data) : 'instagram', source: 'reconnect' };
    }

    const existing = await db
      .collection('social_accounts')
      .where('workspaceId', '==', options.workspaceId)
      .where('platform', '==', 'instagram')
      .limit(20)
      .get();
    if (!existing.empty) {
      const flows = existing.docs.map((d) => flowOf(d.data() as AccountDoc));
      return { variant: flows.every((f) => f === 'unified') ? 'unified' : 'instagram', source: 'existing_account' };
    }
  } catch (error) {
    // error-reporting: log-only — without the account read we cannot tell a
    // new connect from a returning one, so the safe flow, Instagram Login
    console.warn('[instagram login variant] account read failed:', error instanceof Error ? error.message : error);
    return { variant: 'instagram', source: 'fallback' };
  }

  const enabled = await evaluateInstagramUnifiedFlag(userId);
  if (enabled === null) return { variant: 'instagram', source: 'fallback' };
  return { variant: enabled ? 'unified' : 'instagram', source: 'flag' };
}

export { INSTAGRAM_LOGIN_VIA_PARAM };

export function wantsUnifiedOptIn(searchParams: URLSearchParams): boolean {
  return searchParams.get(INSTAGRAM_LOGIN_VIA_PARAM) === 'unified';
}

/** `loginVia=instagram`, exactly: Instagram's own login, no Facebook screen. */
export function wantsInstagramLogin(searchParams: URLSearchParams): boolean {
  return searchParams.get(INSTAGRAM_LOGIN_VIA_PARAM) === 'instagram';
}

/**
 * The query parameter Connect Instagram hands to the Unified Login connect,
 * so the decision is made once: a second evaluation that timed out would
 * bounce the user back, and the two routes could ping-pong.
 */
export const INSTAGRAM_UNIFIED_HANDOFF_PARAM = 'igLogin';

/**
 * Signed with the OAuth state key and TTL, but with no `workspaceId`, so a
 * callback can never accept it as a state.
 */
export function signUnifiedHandoff(userId: string, source: InstagramLoginVariantSource): string | null {
  return signConnectState({ igUnifiedHandoff: true, uid: userId, source });
}

/** The handoff's source, when it is ours, fresh, and for this user. */
export function readUnifiedHandoff(
  raw: string | null | undefined,
  userId: string,
): InstagramLoginVariantSource | null {
  const claims = verifyConnectState<{ igUnifiedHandoff?: unknown; uid?: unknown; source?: unknown }>(raw);
  if (!claims || claims.igUnifiedHandoff !== true || claims.uid !== userId) return null;
  return typeof claims.source === 'string' ? (claims.source as InstagramLoginVariantSource) : null;
}
