import type { SocialPlatform } from '@/components/socials/platform-brand'
import { INSTAGRAM_PROFESSIONAL_GUIDE } from '@/components/socials/instagram-account-check'
import { BLUESKY_APP_PASSWORDS_URL, DISCORD_WEBHOOK_HELP_URL } from '@/lib/socials/connect-help-urls'
import { connectGuideHref } from '@/lib/socials/connect-guides'

/**
 * What the Connections network detail says about each network before its
 * connect: the requirement, how many "before you connect" steps it has
 * (`socials.networkGuide.<platform>.step<n>Title` / `step<n>Body`), and the
 * guide it links to, where one exists.
 *
 * The requirement is said BEFORE the click on purpose. Every one of these
 * gates is enforced on the platform's side, so a user who misses it is refused
 * there and never comes back to see a toast of ours. In practice that read as a
 * silent nothing: `facebook/callback` was never hit across several
 * attempts, and one user tried Instagram again and again within minutes.
 *
 * Sourced from what our own code demands, not from guesswork:
 *   facebook  — every scope is `pages_*` and the callback reads `/me/accounts`,
 *               erroring `no_facebook_pages`. Meta has not allowed API posting
 *               to personal profiles for years.
 *   instagram — Instagram Business Login (`instagram_business_*`), which Meta
 *               only grants to a professional (Business or Creator) account.
 *   threads   — `threads_basic` needs a Threads profile, created from Instagram.
 *   youtube   — `channels.list?mine=true` returns the one channel picked on
 *               Google's consent screen, so each sign-in connects one channel.
 *               Empty means the identity picked has no channel, usually the
 *               personal account instead of the Brand Account, and a retry
 *               that picks the Brand Account connects (#2901), so step 2
 *               names that second Google screen.
 *   linkedin  — `rw_organization_admin` lists the pages the user administers
 *               (`organizationAcls`), and the picker ticks profile and pages.
 *   tiktok    — the scopes are `video.publish` / `video.upload` only.
 *   pinterest — the publisher requires a numeric `board_id`, chosen in compose.
 *   bluesky   — signs in with an app password; the form refuses the main one.
 *   discord   — a channel webhook, which needs Manage Webhooks on the server.
 *   mastodon  — asks for the server first (`/connect/mastodon/server`).
 *   telegram  — a channel with Antwork's bot as an admin with Post messages,
 *               or a group with the bot as a member; the connect form checks.
 *   google_business — a location the Google account owns or manages
 *               (`no_locations_found` otherwise); the picker lists them, and
 *               Google refuses a post to an unverified one.
 *   slack     — one Slack workspace, posting as the person who connects it;
 *               each post picks a channel they are a member of.
 *
 * A network added to `PLATFORM_ORDER` needs an entry here (the Record type
 * says so) and its `socials.networkGuide.<platform>` strings in en and es.
 */
/**
 * Facebook's guide is our troubleshooting section, not Meta's "create a Page"
 * alone: it covers creating a Page, getting full control of a Page someone else
 * owns, and a Page in a Business portfolio (#2697): a connect can be refused
 * with `no_facebook_pages` or reach the business-access retry.
 */
const FACEBOOK_PAGE_GUIDE = connectGuideHref('facebook', 'no-pages')

export interface NetworkGuide {
  steps: number
  /** Where the guide link goes. Its label is `socials.networkGuide.<platform>.guide`. */
  guideHref?: string
  /**
   * The network's connect troubleshooting guide, linked as "Having trouble
   * connecting?" next to the Connect button (`socials.connectGuide.trouble`).
   */
  troubleHref?: string
}

export const NETWORK_GUIDE: Record<SocialPlatform, NetworkGuide> = {
  linkedin: { steps: 2 },
  x: { steps: 2 },
  instagram: { steps: 3, guideHref: INSTAGRAM_PROFESSIONAL_GUIDE, troubleHref: connectGuideHref('instagram') },
  threads: { steps: 2 },
  facebook: { steps: 3, guideHref: FACEBOOK_PAGE_GUIDE, troubleHref: connectGuideHref('facebook') },
  tiktok: { steps: 2 },
  youtube: { steps: 3, guideHref: '/docs/troubleshooting/connect-account#youtube' },
  pinterest: { steps: 2 },
  bluesky: { steps: 3, guideHref: BLUESKY_APP_PASSWORDS_URL },
  discord: { steps: 3, guideHref: DISCORD_WEBHOOK_HELP_URL },
  mastodon: { steps: 3 },
  telegram: { steps: 3 },
  google_business: { steps: 3 },
  slack: { steps: 3 },
}
