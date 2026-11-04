/**
 * Platform-related utility functions
 */

/**
 * Get the logo path for a given platform
 */
export function getPlatformLogo(platform: string): string | null {
  switch (platform) {
    case 'linkedin':
      return '/linkedin-logo.svg'
    case 'x':
      return '/x-logo.svg'
    case 'facebook':
      return '/facebook-logo.svg'
    case 'threads':
      return '/threads-logo.webp'
    case 'youtube':
      return '/youtube-logo.svg'
    case 'instagram':
      return '/instagram-logo.png'
    case 'tiktok':
      return '/tiktok-logo.svg'
    case 'pinterest':
      return '/pinterest-logo.svg'
    case 'bluesky':
      return '/bluesky-logo.svg'
    case 'discord':
      return '/discord-logo.svg'
    case 'mastodon':
      return '/mastodon-logo.svg'
    case 'telegram':
      return '/telegram-logo.svg'
    case 'google_business':
      return '/google-business-logo.png'
    case 'slack':
      return '/slack-logo.svg'
    default:
      return null
  }
}

/**
 * Whether the platform logo needs to be inverted (brightness-0 invert) on dark backgrounds.
 */
export function platformLogoNeedsInvert(platform: string): boolean {
  return platform === 'x' || platform === 'tiktok' || platform === 'threads'
}

/**
 * Get the display name for a given platform
 */
export function getPlatformDisplayName(platform: string): string {
  switch (platform) {
    case 'x':
      return 'X (Twitter)'
    case 'linkedin':
      return 'LinkedIn'
    case 'facebook':
      return 'Facebook'
    case 'threads':
      return 'Threads'
    case 'youtube':
      return 'YouTube Shorts'
    case 'instagram':
      return 'Instagram'
    case 'tiktok':
      return 'TikTok'
    case 'pinterest':
      return 'Pinterest'
    case 'bluesky':
      return 'Bluesky'
    case 'discord':
      return 'Discord'
    case 'mastodon':
      return 'Mastodon'
    case 'telegram':
      return 'Telegram'
    case 'google_business':
      return 'Google Business Profile'
    case 'slack':
      return 'Slack'
    default:
      return platform
  }
}


/**
 * Icon asset for a platform, for rendering next to an account.
 *
 * `invert` means the asset is black and needs `brightness-0 invert` on dark
 * surfaces; `unoptimized` means it must bypass next/image optimisation.
 *
 * Note this uses the white Threads mark. `getPlatformLogo` above returns the
 * full-colour `threads-logo.webp` instead — the two are deliberately different
 * assets, so pick the helper that matches the surface you are rendering on.
 */
export function getPlatformIconAsset(
  platform: string
): { src: string; invert?: boolean; unoptimized?: boolean } {
  switch (platform) {
    case 'linkedin':
      return { src: '/linkedin-logo.svg' }
    case 'x':
      return { src: '/x-logo.svg', invert: true }
    case 'facebook':
      return { src: '/facebook-logo.svg' }
    case 'threads':
      return { src: '/threads-white-icon.webp', unoptimized: true }
    case 'youtube':
      return { src: '/youtube-logo.svg' }
    case 'instagram':
      return { src: '/Instagram_logo_2022.svg.webp', unoptimized: true }
    case 'tiktok':
      return { src: '/tiktok-logo.svg', invert: true }
    case 'pinterest':
      return { src: '/pinterest-logo.svg' }
    case 'bluesky':
      return { src: '/bluesky-logo.svg' }
    case 'discord':
      return { src: '/discord-logo.svg' }
    case 'mastodon':
      return { src: '/mastodon-logo.svg' }
    case 'telegram':
      return { src: '/telegram-logo.svg' }
    case 'google_business':
      return { src: '/google-business-logo.png' }
    case 'slack':
      return { src: '/slack-logo.svg' }
    default:
      return { src: '' }
  }
}
