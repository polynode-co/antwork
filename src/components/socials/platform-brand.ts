/**
 * The publishing platforms, as name and mark.
 *
 * Lived inside the old connect chip until the accounts list needed the same
 * logos for its row marks. Deliberately not `getPlatformIconAsset` from
 * `platform-utils`: that map hands back `/threads-white-icon.webp`, which is
 * invisible on any of our light surfaces — it exists for dark platform badges.
 */

import { isGatedPlatform } from '@/lib/platforms/gated'

export type SocialPlatform =
  | 'linkedin'
  | 'x'
  | 'facebook'
  | 'threads'
  | 'youtube'
  | 'instagram'
  | 'tiktok'
  | 'pinterest'
  | 'bluesky'
  | 'discord'
  | 'mastodon'
  | 'telegram'
  | 'google_business'
  | 'slack'

export const PLATFORM_BRAND: Record<SocialPlatform, { name: string; logo: string }> = {
  linkedin: { name: 'LinkedIn', logo: '/linkedin-logo.svg' },
  x: { name: 'X', logo: '/x-logo.svg' },
  instagram: { name: 'Instagram', logo: '/instagram-logo.png' },
  threads: { name: 'Threads', logo: '/threads-logo.webp' },
  facebook: { name: 'Facebook', logo: '/facebook-logo.svg' },
  tiktok: { name: 'TikTok', logo: '/tiktok-logo.svg' },
  youtube: { name: 'YouTube', logo: '/youtube-logo.svg' },
  pinterest: { name: 'Pinterest', logo: '/pinterest-logo.svg' },
  bluesky: { name: 'Bluesky', logo: '/bluesky-logo.svg' },
  discord: { name: 'Discord', logo: '/discord-logo.svg' },
  mastodon: { name: 'Mastodon', logo: '/mastodon-logo.svg' },
  telegram: { name: 'Telegram', logo: '/telegram-logo.svg' },
  google_business: { name: 'Google Business Profile', logo: '/google-business-logo.png' },
  slack: { name: 'Slack', logo: '/slack-logo.svg' },
}

/** The order the Connections network list draws them in, top to bottom. */
export const PLATFORM_ORDER: SocialPlatform[] = [
  'linkedin',
  'x',
  'instagram',
  'threads',
  'facebook',
  'tiktok',
  'youtube',
  'pinterest',
  'bluesky',
  'discord',
  'mastodon',
  'telegram',
  'google_business',
  'slack',
]

/**
 * `PLATFORM_ORDER` without the gated networks (`platforms/gated.ts`): what a
 * public page, a count or a list anyone can see draws.
 */
export const PUBLIC_PLATFORM_ORDER: SocialPlatform[] = PLATFORM_ORDER.filter((p) => !isGatedPlatform(p))

/**
 * The connect chips on Connections ("Add a network"), left to right. A fixed
 * order, not a live query per page load. Networks missing here keep
 * `PLATFORM_ORDER`'s order and fall to the end.
 */
export const CONNECT_CHIP_ORDER: SocialPlatform[] = [
  'instagram',
  'youtube',
  'linkedin',
  'tiktok',
  'x',
  'facebook',
  'pinterest',
  'threads',
  'telegram',
  'google_business',
  'bluesky',
  'discord',
  'mastodon',
  'slack',
]

/** `platforms` in `CONNECT_CHIP_ORDER`; one missing from it goes last, in its given order. */
export function byConnectOrder(platforms: readonly SocialPlatform[]): SocialPlatform[] {
  const rank = (p: SocialPlatform) => {
    const i = CONNECT_CHIP_ORDER.indexOf(p)
    return i === -1 ? CONNECT_CHIP_ORDER.length : i
  }
  return [...platforms].sort((a, b) => rank(a) - rank(b))
}
