/**
 * `/live`'s chart: every post published through Antwork, per day and
 * network. Client-safe: types and constants only.
 */

export const LIVE_RANGES = [7, 30, 90] as const
export type LiveRange = (typeof LIVE_RANGES)[number]

export function isLiveRange(value: unknown): value is LiveRange {
  return (LIVE_RANGES as readonly number[]).includes(Number(value))
}

export interface PublishedDay {
  /** `YYYY-MM-DD`, UTC. */
  date: string
  /** Posts per network that day; networks with none are absent. */
  counts: Record<string, number>
}

export interface PublishedByDay {
  range: LiveRange
  /** Oldest first, every day of the range present (empty days included). */
  days: PublishedDay[]
  /** Networks with posts in the range, most first. */
  networks: { id: string; name: string; logo: string; color: string; total: number }[]
  total: number
  /** The same number of days just before the range; 0 when nothing was published (or measured) then. */
  previousTotal: number
  generatedAt: string
  /** Development without a PostHog key only: made-up figures. */
  sample: boolean
}

/**
 * One colour per network for the stacked bars: the network's own brand hue
 * where two would not collide (LinkedIn and Facebook are both blue, so
 * Facebook takes the lighter one).
 */
export const NETWORK_COLORS: Record<string, string> = {
  instagram: '#E1306C',
  linkedin: '#0A66C2',
  facebook: '#7FB2F0',
  x: '#1A1A1A',
  threads: '#9A948C',
  tiktok: '#25C2C8',
  youtube: '#E5352B',
  pinterest: '#BD081C',
  bluesky: '#4F9BFF',
  mastodon: '#6364FF',
  google_business: '#34A853',
  telegram: '#2AABEE',
  discord: '#5865F2',
  slack: '#4A154B',
}
