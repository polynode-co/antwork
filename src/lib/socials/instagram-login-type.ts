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
 * - `existing_account`: Facebook's split only now (`facebook-login-variant.ts`),
 *   a plain connect kept on the flow of the workspace's existing accounts.
 *   Instagram dropped it: a new Instagram connect goes to the flag, and the
 *   Instagram Login callback keeps a Facebook-route doc's flow instead;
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
  | 'opt_out'
  | 'fallback';

const LOGIN_TYPES: ReadonlySet<string> = new Set<InstagramLoginType>(['unified', 'instagram']);
const VARIANT_SOURCES: ReadonlySet<string> = new Set<InstagramLoginVariantSource>([
  'flag',
  'tester',
  'reconnect',
  'existing_account',
  'client_link',
  'opt_in',
  'opt_out',
  'fallback',
]);

export function isInstagramLoginType(value: unknown): value is InstagramLoginType {
  return typeof value === 'string' && LOGIN_TYPES.has(value);
}

/**
 * Facebook's split (`facebook-login-variant.ts`) records the same two
 * properties: `unified`, or `facebook` for today's Facebook Login. Its sources
 * are a subset of Instagram's (no `opt_in`).
 */
export type MetaLoginType = InstagramLoginType | 'facebook';

const LOGIN_TYPES_BY_PLATFORM: Record<string, ReadonlySet<string>> = {
  instagram: LOGIN_TYPES,
  facebook: new Set<MetaLoginType>(['unified', 'facebook']),
};

/**
 * The `login_type` (and, on `social_connect_started`, `login_variant_source`)
 * properties for a connect event. Empty for every platform but Instagram and
 * Facebook and for any value outside that platform's allowlist, so other
 * platforms' event shapes stay exactly as they were.
 */
export function instagramLoginProps(
  platform: string,
  loginType: unknown,
  source?: unknown,
): { login_type?: MetaLoginType; login_variant_source?: InstagramLoginVariantSource } {
  const allowed = LOGIN_TYPES_BY_PLATFORM[platform];
  if (!allowed || typeof loginType !== 'string' || !allowed.has(loginType)) return {};
  return {
    login_type: loginType as MetaLoginType,
    ...(typeof source === 'string' && VARIANT_SOURCES.has(source)
      ? { login_variant_source: source as InstagramLoginVariantSource }
      : {}),
  };
}

/**
 * The connect parameter that picks the flow: `loginVia=unified` opts into
 * Unified Login, `loginVia=instagram` into Instagram's own login. Any other
 * value is ignored, and a client link never honours it. Here, not in
 * `instagram-login-variant.ts`, so the browser can import it without
 * pulling in firebase-admin.
 */
export const INSTAGRAM_LOGIN_VIA_PARAM = 'loginVia';
