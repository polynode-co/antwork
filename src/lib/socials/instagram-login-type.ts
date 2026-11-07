/**
 * Which Meta flow an Instagram connect went through, as the connect funnel
 * records it. `unified` is Unified Login (Facebook Login for Business,
 * `instagram-unified-login.ts`), `instagram` is Instagram Login. Distinct from
 * the stored `loginType` field on the account (`unified_login` /
 * `instagram_business_login`), which names the token, not the experiment arm.
 */
export type InstagramLoginType = 'unified' | 'instagram';

/**
 * Why the connect got the flow it did:
 * - `flag`: a new connect, split by the `instagram-unified-login` flag;
 * - `tester`: on the Unified Login tester list, always unified;
 * - `reconnect`: a reconnect, kept on the account's current flow;
 * - `existing_account`: a plain connect in a workspace that already holds an
 *   Instagram account, kept on that account's flow so the callback never
 *   moves it;
 * - `client_link`: a client connecting from an Agency client link, never split;
 * - `opt_in`: the user asked for Unified Login (`loginVia=unified`, the
 *   "Reconnect with Facebook login" move that viral discovery offers an
 *   Instagram Login account), whatever the flag or the account's flow;
 * - `fallback`: the flag or the account read failed, so Instagram Login.
 *
 * Only `flag` connects are the experiment; the rest are excluded from it.
 */
export type InstagramLoginVariantSource =
  | 'flag'
  | 'tester'
  | 'reconnect'
  | 'existing_account'
  | 'client_link'
  | 'opt_in'
  | 'fallback';

const LOGIN_TYPES: ReadonlySet<string> = new Set<InstagramLoginType>(['unified', 'instagram']);
const VARIANT_SOURCES: ReadonlySet<string> = new Set<InstagramLoginVariantSource>([
  'flag',
  'tester',
  'reconnect',
  'existing_account',
  'client_link',
  'opt_in',
  'fallback',
]);

export function isInstagramLoginType(value: unknown): value is InstagramLoginType {
  return typeof value === 'string' && LOGIN_TYPES.has(value);
}

/**
 * The `login_type` (and, on `social_connect_started`, `login_variant_source`)
 * properties for a connect event. Empty for every platform but Instagram and
 * for any value outside the allowlist, so other platforms' event shapes stay
 * exactly as they were.
 */
export function instagramLoginProps(
  platform: string,
  loginType: unknown,
  source?: unknown,
): { login_type?: InstagramLoginType; login_variant_source?: InstagramLoginVariantSource } {
  if (platform !== 'instagram' || !isInstagramLoginType(loginType)) return {};
  return {
    login_type: loginType,
    ...(typeof source === 'string' && VARIANT_SOURCES.has(source)
      ? { login_variant_source: source as InstagramLoginVariantSource }
      : {}),
  };
}
