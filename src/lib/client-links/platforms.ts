import { PLATFORM_ORDER, type SocialPlatform } from '@/components/socials/platform-brand'
import { isGatedPlatform } from '@/lib/platforms/gated'

/**
 * The networks a client can connect from their client link: all of them.
 *
 * Every connect route takes the link as its principal (`resolveConnectPrincipal`),
 * every callback records the client from the signed state (`connectActorId`),
 * and every landing comes back to the client's pages (`connect-return.ts`).
 * The four with an account picker (LinkedIn, Facebook, YouTube, Google
 * Business Profile) answer it on `(public)/client/[token]/select`; Bluesky,
 * Mastodon, Telegram and Discord use their public sign-in forms (`(public)/connect/[platform]/sign-in`), which
 * never needed a login. Order is the app's own (`PLATFORM_ORDER`). A gated
 * platform (`platforms/gated.ts`) is never offered: a client is no tester.
 */
export const CLIENT_CONNECT_PLATFORMS: readonly SocialPlatform[] = PLATFORM_ORDER.filter((p) => !isGatedPlatform(p))

export function isClientConnectPlatform(value: unknown): value is SocialPlatform {
  return typeof value === 'string' && (CLIENT_CONNECT_PLATFORMS as readonly string[]).includes(value)
}
