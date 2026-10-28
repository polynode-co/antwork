import { PLATFORM_ORDER, type SocialPlatform } from '@/components/socials/platform-brand'

/**
 * The networks a client can connect from their client link: all of them.
 *
 * Every connect route takes the link as its principal (`resolveConnectPrincipal`),
 * every callback records the client from the signed state (`connectActorId`),
 * and every landing comes back to the client's pages (`connect-return.ts`).
 * The three with an account picker (LinkedIn, Facebook, YouTube) answer it on
 * `(public)/client/[token]/select`; Bluesky, Mastodon, Telegram and Discord
 * use their public sign-in forms (`(public)/connect/[platform]/sign-in`), which
 * never needed a login. Order is the app's own (`PLATFORM_ORDER`).
 */
export const CLIENT_CONNECT_PLATFORMS: readonly SocialPlatform[] = PLATFORM_ORDER

export function isClientConnectPlatform(value: unknown): value is SocialPlatform {
  return typeof value === 'string' && (CLIENT_CONNECT_PLATFORMS as readonly string[]).includes(value)
}
