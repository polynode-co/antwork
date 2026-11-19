/**
 * Every place Antwork is listed, and the tagged URL each one points at.
 *
 *
 * The tagged URL is DERIVED from `id`, never stored, so a listing cannot carry
 * a `utm_source` this file does not know about. That matters because the whole
 * point of tagging is the read-back: PostHog's `$channel_type` and the
 * acquisition insights resolve these tags, so every listing must carry one.
 */

/**
 * The site origin.
 *
 * Deliberately a local constant rather than an import of `siteConfig` from
 * `@/lib/seo`: that module imports THIS one for its `sameAs` set, and a cycle
 * between the two is a fragility nobody needs for one string. The test asserts
 * the two agree, which is the same guarantee without the edge.
 */
const SITE_ORIGIN = 'https://antwork.io'

export type ListingStatus = 'live' | 'pending' | 'not-submitted' | 'rejected'

export type ListingKind =
  | 'mcp-registry'
  | 'product-directory'
  | 'app-store'
  | 'awesome-list'

export type Listing = {
  /**
   * Slug, and ALSO the `utm_source` value. One field rather than two so the
   * ledger and the analytics read-back cannot disagree.
   */
  id: string
  name: string
  kind: ListingKind
  /** The antwork.io path this listing sends people to. */
  landingPath: string
  /** Our page on their site. `null` when not submitted, or not yet recorded. */
  profileUrl: string | null
  /** ISO date, or `null` if it predates this ledger and nobody wrote it down. */
  submittedAt: string | null
  status: ListingStatus
  /** Can we edit the listing? Decides whether a wrong URL is fixable. */
  ours: boolean
  /** Does the URL we got in there carry UTM? */
  tagged: boolean
  notes: string
  /**
   * The next concrete action and who owns it, as "Iker: ..." or "Claude: ...".
   * Required on every pending or not-submitted row (the test enforces it), so
   * nothing sits in a queue without someone knowing what unblocks it.
   */
  nextStep?: string
  /**
   * ISO date to check again, set from the platform's own stated turnaround.
   * `npm run listings:due` lists every row whose date has passed.
   */
  followUpAt?: string
  /** Backlog order for not-submitted rows; 1 is next. */
  priority?: number
}

/**
 * Landing-page choice, measured rather than assumed.
 *
 * point at `/docs/*` are historical and not ours to change.
 */
export const LISTINGS: readonly Listing[] = [
  {
    id: 'mcp-registry',
    name: 'Official MCP registry',
    landingPath: '/',
    profileUrl: 'https://registry.modelcontextprotocol.io/v0/servers?search=io.antwork/social',
    status: 'live',
  },
  {
    id: 'glama',
    name: 'Glama',
    landingPath: '/',
    profileUrl: 'https://glama.ai/mcp/connectors/io.antwork/social',
    status: 'live',
  },
  {
    id: 'smithery',
    name: 'Smithery',
    landingPath: '/',
    profileUrl: 'https://smithery.ai/servers/iker-gonzalez/antwork',
    status: 'live',
  },
  {
    id: 'mcpservers-org',
    name: 'mcpservers.org',
    landingPath: '/docs/mcp',
    profileUrl: 'https://mcpservers.org/servers/antwork-io-docs-mcp',
    status: 'live',
  },
  {
    id: 'uneed',
    name: 'Uneed',
    landingPath: '/',
    profileUrl: 'https://www.uneed.best/tool/antwork',
    status: 'live',
  },
  {
    id: 'producthunt',
    name: 'Product Hunt',
    landingPath: '/',
    profileUrl: null,
    status: 'live',
  },
  {
    id: 'tensorblock-awesome',
    name: 'TensorBlock/awesome-mcp-servers',
    landingPath: '/',
    profileUrl: 'https://github.com/TensorBlock/awesome-mcp-servers/blob/main/docs/social-media--content-platforms.md',
    status: 'live',
  },
  {
    id: 'chatgpt-apps',
    name: 'ChatGPT apps directory',
    landingPath: '/',
    profileUrl: 'https://chatgpt.com/plugins/plugin_asdk_app_6ac36cf55bac8191817aa3d3d7cf7b80',
    status: 'live',
  },
  {
    id: 'launchmcp',
    name: 'Launch MCP',
    landingPath: '/',
    profileUrl: 'https://launchmcp.co/mcp/servers/library/ai-social-media-manager-for-chatgpt-and-claude',
    status: 'live',
  },
  {
    id: 'github-mcp-registry',
    name: 'GitHub MCP Registry',
    landingPath: '/',
    profileUrl: null,
    status: 'live',
  },
  {
    id: 'awesome-remote-mcp-punkpeye',
    name: 'punkpeye/awesome-remote-mcp-servers',
    landingPath: '/',
    profileUrl: null,
    status: 'live',
  },
  {
    id: 'cursor-directory',
    name: 'Cursor Directory',
    landingPath: '/',
    profileUrl: 'https://cursor.directory/plugins/antwork',
    status: 'live',
  },
  {
    id: 'viasocket',
    name: 'viaSocket',
    landingPath: '/',
    profileUrl: 'https://viasocket.com/integrations/antwork',
    status: 'live',
  },
  {
    id: 'postman',
    name: 'Postman API Network',
    landingPath: '/',
    profileUrl: 'https://www.postman.com/iker-5392817/antwork',
    status: 'live',
  },
  {
    id: 'make',
    name: 'Make',
    landingPath: '/',
    profileUrl: 'https://www.make.com/en/integrations/antwork',
    status: 'live',
  },
]

/**
 * The URL to hand a directory.
 *
 * `utm_medium=referral` keeps these out of `social`: `producthunt.com` and
 * similar hosts would otherwise be filed as social traffic, the one channel
 */
export function listingUrl(entry: Pick<Listing, 'id' | 'landingPath'>): string {
  const [path, existingQuery] = entry.landingPath.split('?')
  const params = new URLSearchParams(existingQuery)
  params.set('utm_source', entry.id)
  params.set('utm_medium', 'referral')
  return `${SITE_ORIGIN}${path}?${params.toString()}`
}

/**
 * Live listings as schema.org `sameAs` candidates.
 *
 * These are OUTBOUND profile URLs and must never be the tagged inbound ones:
 * `sameAs` names other profiles of this entity, so pointing it back at our own
 * campaign-tagged homepage would be both wrong and crawler-visible noise.
 */
export function listingProfiles(): string[] {
  return LISTINGS.filter((l) => l.status === 'live' && l.profileUrl).map((l) => l.profileUrl as string)
}

export { SITE_ORIGIN as LISTING_SITE_ORIGIN }

/**
 * Rows to look at on `today` (ISO date): pending rows whose follow-up date has
 * passed, then the top of the not-submitted backlog. Backs `npm run listings:due`.
 */
export function listingsDue(today: string, backlogSize = 3): { due: Listing[]; next: Listing[] } {
  const due = LISTINGS.filter((l) => l.followUpAt !== undefined && l.followUpAt <= today).sort((a, b) =>
    (a.followUpAt ?? '').localeCompare(b.followUpAt ?? '')
  )
  const next = LISTINGS.filter((l) => l.status === 'not-submitted' && l.priority !== undefined)
    .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
    .slice(0, backlogSize)
  return { due, next }
}
