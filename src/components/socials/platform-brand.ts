/**
 * The eight platforms, as name and mark.
 *
 * Lived inside `social-icon-button.tsx` until the accounts list needed the same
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

export const PLATFORM_BRAND: Record<SocialPlatform, { name: string; logo: string }> = {
  linkedin: { name: 'LinkedIn', logo: '/linkedin-logo.svg' },
  x: { name: 'X', logo: '/x-logo.svg' },
  instagram: { name: 'Instagram', logo: '/instagram-logo.svg' },
  threads: { name: 'Threads', logo: '/threads-logo.webp' },
  facebook: { name: 'Facebook', logo: '/facebook-logo.svg' },
  tiktok: { name: 'TikTok', logo: '/tiktok-logo.svg' },
  youtube: { name: 'YouTube', logo: '/youtube-logo.svg' },
  pinterest: { name: 'Pinterest', logo: '/pinterest-logo.svg' },
}

/** The order the picker draws them in — the design's row, left to right. */
export const PLATFORM_ORDER: SocialPlatform[] = [
  'linkedin',
  'x',
  'instagram',
  'threads',
  'facebook',
  'tiktok',
  'youtube',
  'pinterest',
]
