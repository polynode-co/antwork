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
    case 'reddit':
      return '/reddit-logo.svg'
    case 'tiktok':
      return '/tiktok-logo.svg'
    case 'pinterest':
      return '/pinterest-logo.svg'
    case 'discord':
      return '/discord-logo.svg'
    default:
      return null
  }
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
    case 'reddit':
      return 'Reddit'
    case 'tiktok':
      return 'TikTok'
    case 'pinterest':
      return 'Pinterest'
    case 'discord':
      return 'Discord'
    default:
      return platform
  }
}

