/**
 * The publishing platforms, as name and mark.
 *
 * Lived inside the old connect chip until the accounts list needed the same
 * logos for its row marks. Deliberately not `getPlatformIconAsset` from
 * `platform-utils`: that map hands back `/threads-white-icon.webp`, which is
 * invisible on any of our light surfaces — it exists for dark platform badges.
 */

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
]
