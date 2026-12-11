/**
 * Every place Antwork is listed, and the tagged URL each one points at.
 *
 * Read by `organizationStructuredData` (the live profiles become `sameAs`), by
 * the automate pages (a catalog's own app page), and by its own test, so a
 * wrong entry fails the gate instead of shipping.
 *
 * The tagged URL is DERIVED from `id`, never stored, so a listing cannot carry
 * a `utm_source` this file does not know about. The point of tagging is the
 * read-back: PostHog's `$channel_type` and the acquisition insights resolve
 * these tags, so every listing must carry one.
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

export type ListingStatus = 'live' | 'pending'

export type Listing = {
  /**
   * Slug, and ALSO the `utm_source` value. One field rather than two so the
   * listing and the analytics read-back cannot disagree.
   */
  id: string
  name: string
  /** The antwork.io path this listing sends people to. */
  landingPath: string
  /** Our page on their site. `null` when not recorded yet. */
  profileUrl: string | null
  status: ListingStatus
}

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
    // The directory moved to a new domain and name; the old URL redirects
    // here. The id stays, because it is the `utm_source` the page already
    // links back with.
    id: 'cursor-directory',
    name: 'Grok Build Directory',
    landingPath: '/',
    profileUrl: 'https://grok-build.directory/plugins/antwork',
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
    profileUrl: 'https://www.make.com/integrations/antwork',
    status: 'live',
  },
]

/**
 * The URL to hand a directory.
 *
 * `utm_medium=referral` keeps these out of `social`: `producthunt.com` and
 * similar hosts would otherwise be filed as social traffic.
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
