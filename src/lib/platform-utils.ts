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
    default:
      return platform
  }
}

