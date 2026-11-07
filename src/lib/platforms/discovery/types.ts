/**
 * Viral-post discovery: other people's public posts, read from a network so
 * the user's AI can study what beat its author's baseline and write its own
 * variations. Antwork reads, ranks and describes; it never writes the copy.
 * The engine is `index.ts`; one fetcher per network beside it.
 */

export type DiscoverySource = 'search' | 'account'

/**
 * The networks with a legal read path for other people's posts. Instagram
 * reads a creator only (`source: "account"`, Business Discovery); its search
 * answers `unsupported` (`discoveryUnsupportedReason`).
 */
export const DISCOVERY_PLATFORMS = ['x', 'youtube', 'bluesky', 'mastodon', 'instagram'] as const
export type DiscoveryPlatform = (typeof DISCOVERY_PLATFORMS)[number]

export function isDiscoveryPlatform(value: unknown): value is DiscoveryPlatform {
  return (DISCOVERY_PLATFORMS as readonly unknown[]).includes(value)
}

export type DiscoveredFormat = 'text' | 'image' | 'carousel' | 'video' | 'link'

/** The public counters a network shows on someone else's post. Absent: not shown there (or hidden by its creator, like Instagram likes). */
export interface DiscoveredMetrics {
  likes?: number
  comments?: number
  shares?: number
  quotes?: number
  bookmarks?: number
  views?: number
}

/** One post as a fetcher returns it, before ranking. */
export interface RawDiscoveredPost {
  id: string
  text: string
  url: string | null
  author: { handle: string; name?: string; followers: number | null }
  publishedAt: string | null
  format: DiscoveredFormat
  metrics: DiscoveredMetrics
}

export interface DiscoveredTraits {
  length: string
  firstLine: string
  hashtags: number
  hasLink: boolean
  hasQuestion: boolean
}

export interface DiscoveredPost extends RawDiscoveredPost {
  /** The ranking signal: likes + comments + shares (+ quotes, bookmarks), or views on YouTube. */
  signal: number
  /**
   * How far the post beat its baseline: 1 is typical, 3 is three times the
   * usual. See `scoreBasis` on the result for what it was compared against.
   */
  outlierScore: number
  traits: DiscoveredTraits
}

/**
 * What `outlierScore` compares against:
 * - `followers`: each post's signal per author follower, against the result set's median;
 * - `set`: the signal against the result set's median (some authors' followers unknown);
 * - `author`: one author's posts against that author's own median.
 */
export type ScoreBasis = 'followers' | 'set' | 'author'

export interface DiscoveryFetchInput {
  source: DiscoverySource
  /** `search`: keywords or `#hashtag`. */
  query?: string
  /** `account`: the creator's handle, without `@`. */
  handle?: string
  since: Date
  /** How many posts to ask the network for. */
  pool: number
}

/** A network refusing or failing the read, sorted for the caller. */
export type DiscoveryErrorKind = 'auth' | 'not_found' | 'rate_limited' | 'rejected' | 'unavailable'

export class DiscoveryPlatformError extends Error {
  readonly discoveryKind: DiscoveryErrorKind
  constructor(
    public readonly platform: string,
    kind: DiscoveryErrorKind,
    public readonly status: number,
    detail: string,
  ) {
    super(`${platform} discovery read failed (${status}): ${detail}`)
    this.name = 'DiscoveryPlatformError'
    this.discoveryKind = kind
  }
}

/** Brand check, not `instanceof`: a class is not one value across server chunks. */
export function discoveryErrorKind(error: unknown): DiscoveryErrorKind | null {
  const kind = (error as { discoveryKind?: unknown } | null)?.discoveryKind
  return typeof kind === 'string' ? (kind as DiscoveryErrorKind) : null
}

export function kindForStatus(status: number): DiscoveryErrorKind {
  if (status === 401) return 'auth'
  if (status === 404) return 'not_found'
  if (status === 429) return 'rate_limited'
  if (status >= 500) return 'unavailable'
  return 'rejected'
}
