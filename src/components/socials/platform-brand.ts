/**
 * The publishing platforms, as name and mark.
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
  | 'bluesky'
  | 'discord'
  | 'mastodon'
  | 'telegram'
  | 'google_business'

/**
 * `short` is for a narrow tile (the Connections "connect a network" chips),
 * where the full name would truncate; everything else says `name`.
 */
export const PLATFORM_BRAND: Record<SocialPlatform, { name: string; logo: string; short?: string }> = {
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
  google_business: { name: 'Google Business Profile', short: 'Google Business', logo: '/google-business-logo.png' },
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
  'bluesky',
  'discord',
  'mastodon',
  'telegram',
  'google_business',
]

/**
 * Platforms you must already have something *before* the connect button works.
 *
 * Not decoration. Every entry here is a gate the platform enforces on its own
 * side, which means the user is redirected away, refused by Meta/Google, and —
 * because they never come back — never sees the toast we wrote for it. In prd
 * that reads as a silent nothing: `facebook/callback` was not reached
 * across several attempts, and one user tried Instagram four times in 90 seconds
 * with no idea why it kept not working.
 *
 * So the requirement has to be on the screen BEFORE the click, and it cannot
 * live only in the chip's tooltip — the picker's worst case is a phone, and a
 * tooltip does not open on touch.
 *
 * Sourced from what our own code demands, not from guesswork:
 *   facebook  — every scope is `pages_*` and the callback reads `/me/accounts`,
 *               erroring `no_facebook_pages`. Meta has not allowed API posting
 *               to personal profiles for years.
 *   instagram — we use Instagram Business Login (`instagram_business_basic`,
 *               `…_content_publish`, `…_manage_insights`), which Meta only
 *               grants to a professional (Business or Creator) account.
 *   threads   — `threads_basic` needs a Threads profile, which is created from
 *               Instagram and is not implied by having an Instagram account.
 *   youtube   — the callback errors `no_channel_found` when `channels.list`
 *               comes back empty.
 *   tiktok    — the scopes are `video.publish` / `video.upload` only.
 *   pinterest — the publisher requires a numeric `board_id`, chosen in compose.
 *   bluesky   — signs in with an app password the user creates in Bluesky's
 *               settings first; the sign-in form refuses the main password.
 *   discord   — connects a channel webhook, which only someone with Manage
 *               Webhooks on the server can create.
 *   mastodon  — asks which server the account lives on before the server's
 *               own login (`/connect/mastodon/server`).
 *   telegram  — a channel (not a group) with Antwork's bot added as an admin
 *               with Post messages; the connect form checks both.
 *   google_business — a business location the Google account owns or
 *               manages; the callback errors `no_locations_found` when
 *               the account lists none.
 *
 * linkedin and x are absent deliberately: an account is the only requirement,
 * and both need nothing more.
 *
 * Whether these are *sufficient* is a different question — see
 * `no_facebook_pages_retry_business` for the case where the page exists but is
 * owned by a Business portfolio we were not allowed to see.
 */
export const PLATFORMS_WITH_REQUIREMENT: SocialPlatform[] = [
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

export function hasRequirement(platform: SocialPlatform): boolean {
  return PLATFORMS_WITH_REQUIREMENT.includes(platform)
}

/**
 * Platforms whose requirement is also printed ON the chip, as one short line.
 *
 */
export const PLATFORMS_WITH_CHIP_NOTE: SocialPlatform[] = ['facebook']

export function hasChipNote(platform: SocialPlatform): boolean {
  return PLATFORMS_WITH_CHIP_NOTE.includes(platform)
}
