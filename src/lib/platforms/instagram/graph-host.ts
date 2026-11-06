import type { SocialAccount } from '@/types/database';

/**
 * Which Graph host an Instagram account's token is good for.
 *
 * - `instagram_business_login` (Instagram Login, the default connect): an
 *   Instagram user token, valid only on graph.instagram.com.
 * - `unified_login` (Meta's "Instagram API with Unified Login", Facebook Login
 *   for Business with a config): a Business Integration System User token,
 *   valid only on graph.facebook.com. `/me` there is the system user, never the
 *   Instagram account, so every call names the IG user id (`accountId`).
 * - `facebook_login` (the old Page-linked connect) and no value: graph.facebook.com.
 */
type LoginTyped = Pick<SocialAccount, 'loginType'> | null | undefined;

export const INSTAGRAM_LOGIN_HOST = 'https://graph.instagram.com';
export const FACEBOOK_GRAPH_HOST = 'https://graph.facebook.com';
/** The Graph version the Unified Login connect and health probe call (the Instagram readers pin their own). */
export const INSTAGRAM_UNIFIED_GRAPH_VERSION = 'v23.0';

export function usesInstagramGraph(account: LoginTyped): boolean {
  return account?.loginType === 'instagram_business_login';
}

export function isUnifiedLogin(account: LoginTyped): boolean {
  return account?.loginType === 'unified_login';
}

export function instagramGraphHost(account: LoginTyped): string {
  return usesInstagramGraph(account) ? INSTAGRAM_LOGIN_HOST : FACEBOOK_GRAPH_HOST;
}
