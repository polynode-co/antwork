import { getAdminDb } from '@/lib/firebase-admin';
import { getPostHogServerClient } from '@/lib/posthog-server-client';

/**
 * Which flow a Connect Facebook takes: today's Facebook Login (page scopes,
 * with the business-access second leg when it finds no Pages) or Unified
 * Login, the Facebook Login for Business dialog with a configuration whose
 * token is a system user's that never expires. The same split as Instagram
 * (`instagram-login-variant.ts`), by its own PostHog flag.
 *
 * Tested 2026-11-09 with a local probe against the configuration below: the
 * dialog makes the person pick (or create) a Business portfolio, lists Pages
 * from every portfolio they manage, and offers a Page outside any portfolio
 * by moving it into the one they picked. `/me/accounts` on the system-user
 * token returns each Page with a Page token that never expires. The open
 * question the split answers is the person with no portfolio at all, who has
 * to create one inside the dialog.
 *
 * In order:
 * 1. a client link's connect is never split (Facebook Login);
 * 2. a tester always gets Unified Login;
 * 3. a reconnect keeps the account's flow (`loginType` on its doc);
 * 4. a plain connect in a workspace that already holds a Facebook Page keeps
 *    that Page's flow, because the callback lands a returning Page on its
 *    existing doc and would rewrite its `loginType`;
 * 5. otherwise the flag, for distinct_id = the Firebase uid.
 *
 * Any failure is Facebook Login, the flow everyone had before.
 */
export const FACEBOOK_UNIFIED_FLAG_KEY = 'facebook-unified-login';

/**
 * "Facebook Pages (Unified test)" in the Meta dashboard (the Antwork Meta app):
 * system-user token, never expires, Pages asset, permissions pages_show_list,
 * pages_manage_posts, pages_read_engagement and read_insights. Not secret, the
 * same for every environment.
 */
export const FACEBOOK_UNIFIED_CONFIG_ID = '1935646400748398';

/** What the account doc's `loginType` says for a Page connected through Unified Login. */
export const FACEBOOK_UNIFIED_LOGIN_TYPE = 'unified_login';
/** And through today's Facebook Login. */
export const FACEBOOK_PLAIN_LOGIN_TYPE = 'facebook_login';

const FLAG_TIMEOUT_MS = 1500;

/** The connect funnel's `login_type` for Facebook. */
export type FacebookLoginType = 'unified' | 'facebook';

/** Why the connect got its flow. Only `flag` connects are the experiment. */
export type FacebookLoginVariantSource = 'flag' | 'tester' | 'reconnect' | 'existing_account' | 'client_link' | 'fallback';

export interface FacebookLoginDecision {
  variant: FacebookLoginType;
  source: FacebookLoginVariantSource;
}

/**
 * Always Unified Login. Iker's accounts only: unlike the Instagram list, no
 * customer is here, because a reconnect would move their Pages' flow.
 */
export const FACEBOOK_UNIFIED_TESTER_IDS: ReadonlySet<string> = new Set([
  'RedactedUid05000000000000000', // tester-1@example.com
  'RedactedUid06000000000000000', // iker.gonzalez@antwork.io
  'RedactedUid07000000000000000', // tester-1@example.com (dev)
  'RedactedUid04000000000000000', // iker.gonzalez@antwork.io (dev)
  'RedactedUid02000000000000000', // the founder's dev account
]);

export function isFacebookUnifiedTester(userId: string | null | undefined): boolean {
  return !!userId && FACEBOOK_UNIFIED_TESTER_IDS.has(userId);
}

/** True, false, or null when the flag could not be read (no client, timeout, error, missing). */
export async function evaluateFacebookUnifiedFlag(distinctId: string): Promise<boolean | null> {
  const client = getPostHogServerClient();
  if (!client) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), FLAG_TIMEOUT_MS);
  });
  try {
    const evaluation = client
      .evaluateFlags(distinctId, { flagKeys: [FACEBOOK_UNIFIED_FLAG_KEY] })
      .then((flags) => {
        const value = flags.getFlag(FACEBOOK_UNIFIED_FLAG_KEY);
        return value === undefined ? null : value !== false;
      });
    return await Promise.race([evaluation, timeout]);
  } catch (error) {
    // error-reporting: log-only — the connect falls back to Facebook Login,
    // the flow everyone had before the split
    console.warn('[facebook login variant] flag evaluation failed:', error instanceof Error ? error.message : error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type AccountDoc = { workspaceId?: unknown; platform?: unknown; loginType?: unknown };

const flowOf = (doc: AccountDoc): FacebookLoginType =>
  doc.loginType === FACEBOOK_UNIFIED_LOGIN_TYPE ? 'unified' : 'facebook';

export async function facebookLoginVariant(
  userId: string | null | undefined,
  options: {
    workspaceId: string;
    clientLinkId?: string | null;
    isReconnect?: boolean;
    reauthAccountId?: string | null;
  },
): Promise<FacebookLoginDecision> {
  if (options.clientLinkId || !userId || userId.startsWith('client:')) {
    return { variant: 'facebook', source: 'client_link' };
  }
  if (isFacebookUnifiedTester(userId)) return { variant: 'unified', source: 'tester' };

  try {
    const db = getAdminDb();
    if (options.isReconnect) {
      if (!options.reauthAccountId) return { variant: 'facebook', source: 'reconnect' };
      const snap = await db.collection('social_accounts').doc(String(options.reauthAccountId)).get();
      const data = (snap.exists ? snap.data() : undefined) as AccountDoc | undefined;
      const ours = data && data.workspaceId === options.workspaceId && data.platform === 'facebook';
      return { variant: ours ? flowOf(data) : 'facebook', source: 'reconnect' };
    }

    const existing = await db
      .collection('social_accounts')
      .where('workspaceId', '==', options.workspaceId)
      .where('platform', '==', 'facebook')
      .limit(20)
      .get();
    if (!existing.empty) {
      const flows = existing.docs.map((d) => flowOf(d.data() as AccountDoc));
      return { variant: flows.every((f) => f === 'unified') ? 'unified' : 'facebook', source: 'existing_account' };
    }
  } catch (error) {
    // error-reporting: log-only — without the account read a new connect cannot
    // be told from a returning one, so the safe flow, Facebook Login
    console.warn('[facebook login variant] account read failed:', error instanceof Error ? error.message : error);
    return { variant: 'facebook', source: 'fallback' };
  }

  const enabled = await evaluateFacebookUnifiedFlag(userId);
  if (enabled === null) return { variant: 'facebook', source: 'fallback' };
  return { variant: enabled ? 'unified' : 'facebook', source: 'flag' };
}
