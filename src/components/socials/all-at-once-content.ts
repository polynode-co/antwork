import { getPlatformSpecs, shortsMaxDurationSeconds } from '@/lib/platforms/common/media-specs'
import { CAPTION_LIMITS, PLATFORM_TEXT_LIMITS, SUBSCRIBER_TEXT_LIMITS, type Platform } from '@/lib/platforms/common/text-validations'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated'
import { PLANS } from '@/lib/billing/entitlements'
import { automationClients, automationSlug } from '@/lib/automation-pages'
import { SOCIAL_SLUGS } from '@/lib/cross-links'
import { socialsPath } from './socials-content'

/**
 * `/socials/all-at-once` (#359): how to post one video or post to every
 * network at once from an AI client. English only (`ENGLISH_ONLY_PAGES`).
 *
 * Every number on the page is read from where it is enforced: the media and
 * caption rules from `platform-rules.json` (the same accessors the publish
 * guards use), the plan from `plans.json`, the network and AI app counts from
 * the public lists. The copy is written around them, so a rule change moves
 * the page without an edit here.
 */

export const ALL_AT_ONCE_PATH = '/socials/all-at-once'

/** `surface` in `ai_connect_attempted` for this page's connect buttons; `page` is the path. */
export const ALL_AT_ONCE_SURFACE = 'socials_all_at_once'

/** The link to this page from the /automate leaves of the four networks below. */
export const ALL_AT_ONCE_LINK_LABEL = 'Post to every network at once'

/** The four networks one clip goes to in the hero, in the order the query names them. */
export const HERO_NETWORKS = ['youtube', 'tiktok', 'instagram', 'facebook'] as const

/** What a network needs before a post can go out there. */
export type MediaNeed = 'video' | 'media' | null

export function mediaNeed(platform: string): MediaNeed {
  const types = getPlatformSpecs(platform)?.mediaTypes
  if (!types) throw new Error(`all-at-once: no platform rules for "${platform}"`)
  // The publish guard's branch (`post-readiness.ts`): an image requirement is
  // met by an image or a video, a video requirement only by a video.
  return types.image?.required ? 'media' : types.video?.required ? 'video' : null
}

const n = (value: number) => value.toLocaleString('en-US')
const minutes = (seconds: number) => {
  const m = seconds / 60
  return Number.isInteger(m) ? `${m} min` : `${seconds} s`
}

function joinOr(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`
}

/** "A video, up to 10 min", "An image or a video", "Text, images or a video". */
export function needsLabel(platform: string): string {
  const specs = getPlatformSpecs(platform)
  if (!specs) throw new Error(`all-at-once: no platform rules for "${platform}"`)
  const need = mediaNeed(platform)
  if (need === 'video') {
    const shorts = shortsMaxDurationSeconds(platform)
    if (shorts) return `A video (Shorts up to ${minutes(shorts)})`
    const max = specs.mediaTypes.video?.maxDurationSeconds
    return max ? `A video, up to ${minutes(max)}` : 'A video'
  }
  if (need === 'media') return 'An image or a video'
  const kinds: string[] = []
  const image = specs.mediaTypes.image
  if (image) kinds.push((image.maxItemsPerPost ?? 1) > 1 ? 'images' : 'an image')
  if (specs.mediaTypes.video) kinds.push('a video')
  if (specs.mediaTypes.document) kinds.push('a PDF')
  return joinOr(['Text', ...kinds])
}

/** "2,200", "280 (25,000 with X Premium)", "4,096 (1,024 with media)". */
export function captionLabel(platform: Platform): string {
  const base = n(PLATFORM_TEXT_LIMITS[platform])
  const withMedia = CAPTION_LIMITS[platform]
  if (withMedia) return `${base} (${n(withMedia)} with media)`
  const subscriber = SUBSCRIBER_TEXT_LIMITS[platform]
  if (subscriber && platform === 'x') return `${base} (${n(subscriber)} with X Premium)`
  return base
}

/** The short rule under each hero card: "Video · Shorts up to 3 min", "Image or video · 2,200". */
export function heroRuleLine(platform: Platform): string {
  const need = mediaNeed(platform)
  const kind = need === 'video' ? 'Video' : need === 'media' ? 'Image or video' : 'Any post'
  const shorts = shortsMaxDurationSeconds(platform)
  if (shorts) return `${kind} · Shorts up to ${minutes(shorts)}`
  return `${kind} · caption up to ${n(PLATFORM_TEXT_LIMITS[platform])}`
}

/** The networks the rules table lists: the ones that need media first, then the hub's order. */
export function tableNetworks(): Platform[] {
  const rank = (p: Platform) => (mediaNeed(p) === 'video' ? 0 : mediaNeed(p) === 'media' ? 1 : 2)
  const order = (p: Platform) => {
    const i = (SOCIAL_SLUGS as readonly string[]).indexOf(p)
    return i < 0 ? SOCIAL_SLUGS.length : i
  }
  return [...PUBLIC_PLATFORMS].sort((a, b) => rank(a) - rank(b) || order(a) - order(b))
}

export function displayName(platform: string): string {
  const name = getPlatformSpecs(platform)?.displayName
  if (!name) throw new Error(`all-at-once: no platform rules for "${platform}"`)
  return name
}

/** The numbers the copy refers to. */
export function allAtOnceVars() {
  const networks = PUBLIC_PLATFORMS.length
  return {
    networks,
    more: networks - HERO_NETWORKS.length,
    free: PLANS.free.accounts,
    // Claude and ChatGPT are named; the rest are counted.
    otherApps: automationClients().length - 2,
  }
}

export interface AllAtOnceLink {
  href: string
  label: string
}

/** Where the page sends a reader on: the two AI app pages it names, then every network page. */
export function allAtOnceLinks(): { ai: AllAtOnceLink[]; networks: AllAtOnceLink[] } {
  return {
    ai: [
      { href: `/automate/${automationSlug('claude-desktop')}`, label: 'Post from Claude' },
      { href: `/automate/${automationSlug('chatgpt')}`, label: 'Post from ChatGPT' },
      { href: '/automate', label: 'Every AI app' },
    ],
    networks: SOCIAL_SLUGS.filter((slug) => (PUBLIC_PLATFORMS as readonly string[]).includes(slug)).map((slug) => ({
      href: socialsPath(slug),
      label: slug === 'x' ? 'X' : displayName(slug),
    })),
  }
}

type V = ReturnType<typeof allAtOnceVars>

export const ALL_AT_ONCE = {
  meta: {
    title: 'How to Post on All Social Media at Once (One Request) | Antwork',
    description: (v: V) =>
      `Post one video or post to YouTube Shorts, TikTok, Instagram Reels, Facebook and ${v.more} more networks at once from Claude or ChatGPT. A caption per network, now or scheduled. Free for ${v.free} accounts.`,
  },
  crumb: 'Post on all social media at once',
  crumbShort: 'All at once',
  h1: 'How to post on all social media at once',
  answer: (v: V) =>
    `Connect your accounts to Antwork, add Antwork to Claude or ChatGPT, and send one request with your video or post. Your AI writes a caption for each network, Antwork checks each one against that network's rules, and every version goes out now or at the time you pick: YouTube Shorts, TikTok, Instagram Reels, Facebook and ${v.more} more networks.`,
  cta: 'Add Antwork to Claude',
  ctaCopied: 'URL copied, opening Claude',
  alt: 'or add it to ChatGPT',
  altCopied: 'Opening ChatGPT',
  fine: (v: V) => `Free for ${v.free} accounts · no card`,
  scene: {
    from: 'You, in Claude',
    msg: 'Post this clip to YouTube Shorts, TikTok, Instagram Reels and Facebook at 6pm. Write each caption the way that account already posts.',
    title: 'One clip, four versions',
    meta: 'Today · 18:00',
    status: 'Scheduled',
    toast: 'You approved 4 posts · one per network',
    captions: {
      youtube: 'Title: The desk build, in 60 seconds',
      tiktok: 'day 3 of the scrap-wood desk. the legs are finally even 🪚',
      instagram: 'Scrap wood → desk. Day 3, and it finally stands. #woodworking',
      facebook: 'Three days, one pile of scrap wood, one desk. Here is how it came together.',
    } as Record<(typeof HERO_NETWORKS)[number], string>,
    labels: {
      youtube: 'YouTube Shorts',
      tiktok: 'TikTok',
      instagram: 'Instagram Reels',
      facebook: 'Facebook',
    } as Record<(typeof HERO_NETWORKS)[number], string>,
  },
  stepsTitle: 'The steps, from one request',
  steps: [
    {
      title: 'Connect your accounts',
      body: (v: V) =>
        `Sign in to Antwork and connect each network once: YouTube, TikTok, Instagram, Facebook and the rest. Free for ${v.free} accounts.`,
    },
    {
      title: 'Add Antwork to your AI',
      body: () => 'Add it to Claude as a connector or to ChatGPT as an app. Other AI clients connect over MCP.',
    },
    {
      title: 'Send one request',
      body: () =>
        'Attach the video or write the idea, and name the networks. Your AI drafts a caption per account from its recent posts.',
    },
    {
      title: 'Approve: now or later',
      body: () =>
        'Read each version, edit any of them, then publish now or pick a time. Each network goes out on its own.',
    },
  ],
  rules: {
    kicker: 'What each network needs',
    title: (v: V) => `One request, ${v.networks} sets of rules`,
    body: 'Your AI drafts to these limits and Antwork checks them again before anything is sent. A post over a limit, or missing the video a network needs, waits for you instead of failing on the network.',
    head: { network: 'Network', needs: 'Needs', limit: 'Caption limit' },
    note: 'Read from the rules Antwork enforces at publish, so this table changes when they do.',
  },
  spotlight: {
    kicker: 'One post, a version per network',
    title: 'Never one caption pasted everywhere.',
    body: "Before it writes, your AI reads each account's recent posts, so the TikTok caption stays short and the Facebook one tells the story. Each version is its own post with its own time, and if one account needs reconnecting, the others still go out.",
    bullets: [
      'A caption per account, from its own recent posts',
      'Publish now, or give each network its own time',
      'One network failing never holds back the rest',
    ],
    cards: [
      { platform: 'instagram', status: 'Scheduled · Tue 18:00', warn: false },
      { platform: 'tiktok', status: 'Published', warn: false },
      { platform: 'facebook', status: 'Needs you · reconnect the Page', warn: true },
    ] as { platform: (typeof HERO_NETWORKS)[number]; status: string; warn: boolean }[],
  },
  faqTitle: 'Posting everywhere at once, answered',
  faq: [
    {
      q: 'Can I post one video to YouTube Shorts, TikTok, Instagram Reels and Facebook at once?',
      a: () =>
        'Yes. Attach the video once and name the networks. Antwork creates one post per account, each with its own caption, and sends them together or at the times you pick.',
    },
    // "Is it free?" goes second, from `freePlanFaq` (the /automate leaves' answer).
    {
      q: 'Does every network get the same caption?',
      a: () =>
        "No. Your AI writes a version per account from that account's recent posts, within that network's limit. You can edit any version before it goes out.",
    },
    {
      q: 'Can I schedule instead of posting now?',
      a: () => 'Yes. Publish everything now, or give each network its own time on one calendar.',
    },
    {
      q: 'What happens if one network rejects the post?',
      a: () =>
        'Only that version stops. The others still publish, and the one that failed says why, so you can fix it and send it again.',
    },
    {
      q: 'Which AI apps can do this?',
      a: (v: V) =>
        `Claude and ChatGPT, and ${v.otherApps} more AI apps that connect to Antwork over MCP. Every one is on the AI agents page.`,
    },
  ],
  linksAi: 'From your AI',
  linksNetworks: 'Each network',
  final: {
    headline: 'One request. Every network.',
    sub: 'Connect your accounts, add Antwork to your AI, send the video once.',
  },
}
