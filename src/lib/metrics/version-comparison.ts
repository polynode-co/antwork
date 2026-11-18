/**
 * "Where this post did best": one post with a version per network (the
 * versions share a `campaignId`), its versions compared side by side, and over
 * a window which network wins most often.
 *
 * One video posted to YouTube Shorts, TikTok, Instagram Reels and Facebook at
 * once otherwise has no way to show where it did best (#3044).
 *
 * Pure and browser-safe: it reads `PerformanceRow`s the analytics page, the
 * post details page, MCP `get_performance` and the REST API already hold, so
 * no surface makes a Firestore read for it beyond the rows it has.
 *
 * Making networks comparable:
 *   - The ranking is engagement (likes + comments + shares), the same acts on
 *     every network, summed over only the fields EVERY compared version
 *     measured. YouTube reports no shares, so a YouTube version against a
 *     TikTok one is ranked on likes + comments for both; counting TikTok's
 *     shares would hand it the win for a field YouTube cannot report.
 *   - Views are compared only between versions whose reach counts the same
 *     thing (`basis: 'views'`); a Facebook reach is people, not plays.
 *   - With no engagement field in common, the ranking falls back to views.
 *   - A null is a metric not measured, never a zero.
 */
import type { PerformanceRow } from './performance-core'
import { ENGAGEMENT_FIELDS, isSummable, type ReachBasis } from './metric-model'
import { UNATTRIBUTED } from './resolve-platform'

/** Multi-network posts needed before `networkWins` names a leader with `enoughData: true`. */
export const MIN_COMPARED_POSTS = 3

type EngagementField = (typeof ENGAGEMENT_FIELDS)[number]

export interface VersionEntry {
  postId: string
  platform: string
  accountId: string | null
  url: string | null
  publishedAt: string | null
  /** Plays or opens: only where the platform's reach counts views. */
  views: number | null
  /** What this version's reach-family number counts; `views` above is set only for `views`. */
  reachBasis: ReachBasis | null
  likes: number | null
  comments: number | null
  shares: number | null
  saves: number | null
  /** likes + comments + shares as measured on this version. */
  engagement: number | null
  /** Engagement rate in percent, where the platform gives views or reach. */
  rate: number | null
  /** The ranking score: `rankedBy` summed over `comparedOn`. Null when this version could not be ranked. */
  score: number | null
  /** This version's share of the post's score across the ranked versions, in percent. */
  share: number | null
  /** 1 for the best. Null when this version could not be ranked (nothing measured yet). */
  rank: number | null
}

export interface VersionLeader {
  metric: 'views' | 'likes' | 'comments' | 'shares' | 'saves' | 'rate'
  postId: string
  platform: string
  value: number
  /** The leader's value over the next best; null when the next best is 0. */
  ratio: number | null
  /** How many versions measured this metric (at least two). */
  of: number
}

export interface VersionComparison {
  campaignId: string
  versionCount: number
  /** What ranked the versions; null when fewer than two could be ranked. */
  rankedBy: 'engagement' | 'views' | null
  /** The fields summed into `score` (with `rankedBy: 'views'`, `['views']`). */
  comparedOn: string[]
  /** Best first; versions that could not be ranked last. */
  versions: VersionEntry[]
  winner: { postId: string; platform: string; accountId: string | null; score: number } | null
  runnerUp: { postId: string; platform: string; accountId: string | null; score: number } | null
  /** The winner's score over the runner-up's, one decimal. Null when the runner-up scored 0 or there is no winner. */
  ratio: number | null
  /** The top two scored the same. */
  tie: boolean
  /** Per metric measured on two versions or more, which version led it. */
  leaders: VersionLeader[]
  summary: string
}

export interface NetworkWinsPlatform {
  platform: string
  /** Multi-network posts this platform's version won. */
  wins: number
  /** Multi-network posts with a ranked version on this platform. */
  comparedPosts: number
  /** `wins / comparedPosts`, in percent. */
  winRate: number
  /** Median of the winner-over-runner-up ratio on the posts this platform won. */
  medianRatio: number | null
}

export interface NetworkWins {
  /** Posts with versions on two networks or more, compared with a winner. */
  comparedPosts: number
  /** Multi-network posts in the window that could not be ranked yet (no metrics read on two versions). */
  unranked: number
  enoughData: boolean
  needed: number
  /** Most wins first. */
  platforms: NetworkWinsPlatform[]
  leader: NetworkWinsPlatform | null
  /** The compared posts, best network named, most recent first (at most 10). */
  posts: Array<{ campaignId: string; postId: string; platform: string; ratio: number | null; versionCount: number; publishedAt: string | null }>
  summary: string
}

const round1 = (n: number) => Math.round(n * 10) / 10

function cellValue(row: PerformanceRow, field: keyof PerformanceRow['metrics']): number | null {
  const cell = row.metrics?.[field]
  return cell && isSummable(cell) ? cell.value : null
}

function viewsOf(row: PerformanceRow): number | null {
  const cell = row.metrics?.impressions
  return cell && isSummable(cell) && cell.basis === 'views' ? cell.value : null
}

function ratioOf(a: number, b: number): number | null {
  return b > 0 ? round1(a / b) : null
}

/**
 * The versions of one post, ranked. `rows` are that post's versions (one
 * `campaignId`); rows of other posts are ignored. Null for fewer than two
 * versions: a post on one network has nothing to compare.
 */
export function compareVersions(rows: PerformanceRow[], campaignId?: string): VersionComparison | null {
  const id = campaignId ?? rows.find((r) => r.campaignId)?.campaignId
  if (!id) return null
  const own = rows.filter((r) => r.campaignId === id && r.platform !== UNATTRIBUTED)
  // One row per version: a legacy multi-platform post expands to several rows,
  // each a version of its own on that platform.
  const seen = new Set<string>()
  const versionsRows = own.filter((r) => {
    const key = `${r.postId}:${r.platform}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  if (versionsRows.length < 2) return null

  // Engagement over the fields every version that measured any of them has.
  const engaged = versionsRows.filter((r) => ENGAGEMENT_FIELDS.some((f) => cellValue(r, f) !== null))
  const common = ENGAGEMENT_FIELDS.filter((f) => engaged.every((r) => cellValue(r, f) !== null)) as EngagementField[]
  const viewed = versionsRows.filter((r) => viewsOf(r) !== null)

  let rankedBy: VersionComparison['rankedBy'] = null
  let comparedOn: string[] = []
  let scoreOf: (r: PerformanceRow) => number | null = () => null
  if (engaged.length >= 2 && common.length > 0) {
    rankedBy = 'engagement'
    comparedOn = common
    scoreOf = (r) => (engaged.includes(r) ? common.reduce((n, f) => n + (cellValue(r, f) as number), 0) : null)
  } else if (viewed.length >= 2) {
    rankedBy = 'views'
    comparedOn = ['views']
    scoreOf = viewsOf
  }

  const scored = versionsRows.map((r) => ({ row: r, score: scoreOf(r) }))
  const ranked = scored
    .filter((s): s is { row: PerformanceRow; score: number } => s.score !== null)
    .sort((a, b) => b.score - a.score || a.row.platform.localeCompare(b.row.platform))
  const total = ranked.reduce((n, s) => n + s.score, 0)
  const rankOf = new Map(ranked.map((s, i) => [s.row, i + 1]))

  const entries: VersionEntry[] = [...ranked, ...scored.filter((s) => s.score === null)].map(({ row, score }) => ({
    postId: row.postId,
    platform: row.platform,
    accountId: row.accountId ?? null,
    url: row.url ?? null,
    publishedAt: row.publishedAt,
    views: viewsOf(row),
    reachBasis: row.metrics?.impressions?.basis ?? null,
    likes: cellValue(row, 'likes'),
    comments: cellValue(row, 'comments'),
    shares: cellValue(row, 'shares'),
    saves: cellValue(row, 'saves'),
    engagement: row.engagement,
    rate: row.rate,
    score,
    share: score !== null && total > 0 ? round1((score / total) * 100) : null,
    rank: rankOf.get(row) ?? null,
  }))

  const top = ranked[0]
  const next = ranked[1]
  const tie = !!top && !!next && top.score === next.score
  const winner = top && next && !tie ? { postId: top.row.postId, platform: top.row.platform, accountId: top.row.accountId ?? null, score: top.score } : null
  const runnerUp = winner && next ? { postId: next.row.postId, platform: next.row.platform, accountId: next.row.accountId ?? null, score: next.score } : null
  const ratio = winner && runnerUp ? ratioOf(winner.score, runnerUp.score) : null

  const leaders: VersionLeader[] = []
  const metricOf: Record<VersionLeader['metric'], (e: VersionEntry) => number | null> = {
    views: (e) => e.views,
    likes: (e) => e.likes,
    comments: (e) => e.comments,
    shares: (e) => e.shares,
    saves: (e) => e.saves,
    rate: (e) => e.rate,
  }
  for (const metric of Object.keys(metricOf) as VersionLeader['metric'][]) {
    const measuredOn = entries
      .map((e) => ({ e, v: metricOf[metric](e) }))
      .filter((x): x is { e: VersionEntry; v: number } => x.v !== null)
      .sort((a, b) => b.v - a.v)
    if (measuredOn.length < 2 || measuredOn[0].v === measuredOn[1].v) continue
    leaders.push({
      metric,
      postId: measuredOn[0].e.postId,
      platform: measuredOn[0].e.platform,
      value: measuredOn[0].v,
      ratio: ratioOf(measuredOn[0].v, measuredOn[1].v),
      of: measuredOn.length,
    })
  }

  const what = rankedBy === 'views' ? 'views' : comparedOn.join(' + ')
  let summary = `${versionsRows.length} versions, but fewer than two have metrics read yet, so they cannot be compared.`
  if (tie) {
    summary = `${top.row.platform} and ${next.row.platform} tied on ${what} (${top.score}).`
  } else if (winner && runnerUp) {
    summary =
      ratio !== null
        ? `Did best on ${winner.platform}: ${winner.score} ${what}, ${ratio}x ${runnerUp.platform} (${runnerUp.score}), the runner-up.`
        : `Did best on ${winner.platform}: ${winner.score} ${what}; ${runnerUp.platform}, the runner-up, had 0.`
  }

  return {
    campaignId: id,
    versionCount: versionsRows.length,
    rankedBy,
    comparedOn,
    versions: entries,
    winner,
    runnerUp,
    ratio,
    tie,
    leaders,
    summary,
  }
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return round1(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2)
}

/**
 * Over the rows of a window: every post with versions on two networks or more,
 * which network's version won, and per network how often and by how much
 * (the median winner-over-runner-up ratio on the posts it won).
 *
 * Only posts whose versions span two platforms count: two accounts on the same
 * network compare accounts, not networks.
 */
export function networkWins(rows: PerformanceRow[]): NetworkWins {
  const groups = new Map<string, PerformanceRow[]>()
  for (const r of rows) {
    if (!r.campaignId || r.platform === UNATTRIBUTED) continue
    const list = groups.get(r.campaignId) ?? []
    list.push(r)
    groups.set(r.campaignId, list)
  }

  const perPlatform = new Map<string, { wins: number; compared: number; ratios: number[] }>()
  const posts: NetworkWins['posts'] = []
  let unranked = 0
  for (const [campaignId, list] of groups) {
    if (new Set(list.map((r) => r.platform)).size < 2) continue
    const cmp = compareVersions(list, campaignId)
    if (!cmp) continue
    if (!cmp.winner) {
      if (!cmp.tie) unranked += 1
      continue
    }
    for (const platform of new Set(cmp.versions.filter((v) => v.rank !== null).map((v) => v.platform))) {
      const p = perPlatform.get(platform) ?? { wins: 0, compared: 0, ratios: [] }
      p.compared += 1
      perPlatform.set(platform, p)
    }
    const w = perPlatform.get(cmp.winner.platform)!
    w.wins += 1
    if (cmp.ratio !== null) w.ratios.push(cmp.ratio)
    const publishedAt = cmp.versions.map((v) => v.publishedAt).filter((d): d is string => !!d).sort()[0] ?? null
    posts.push({ campaignId, postId: cmp.winner.postId, platform: cmp.winner.platform, ratio: cmp.ratio, versionCount: cmp.versionCount, publishedAt })
  }

  const platforms: NetworkWinsPlatform[] = [...perPlatform.entries()]
    .map(([platform, p]) => ({
      platform,
      wins: p.wins,
      comparedPosts: p.compared,
      winRate: p.compared ? Math.round((p.wins / p.compared) * 100) : 0,
      medianRatio: median(p.ratios),
    }))
    .sort((a, b) => b.wins - a.wins || b.winRate - a.winRate || a.platform.localeCompare(b.platform))

  const comparedPosts = posts.length
  const top = platforms[0]
  const leader = top && top.wins > 0 && (platforms.length < 2 || platforms[1].wins < top.wins) ? top : null
  posts.sort((a, b) => String(b.publishedAt ?? '').localeCompare(String(a.publishedAt ?? '')))

  let summary: string
  if (!comparedPosts) {
    summary = unranked
      ? `${unranked} post${unranked === 1 ? '' : 's'} went out on several networks, but their versions have no metrics read yet to compare.`
      : 'No post in this window went out on two networks or more, so there is nothing to compare.'
  } else if (leader) {
    const by = leader.medianRatio !== null ? `, by a median ${leader.medianRatio}x the runner-up` : ''
    summary = `${leader.platform} did best on ${leader.wins} of ${comparedPosts} post${comparedPosts === 1 ? '' : 's'} that went out on several networks${by}.`
  } else {
    const tied = platforms.filter((p) => p.wins === top.wins).map((p) => p.platform)
    summary = `${tied.join(' and ')} each did best on ${top.wins} of ${comparedPosts} posts that went out on several networks.`
  }

  return {
    comparedPosts,
    unranked,
    enoughData: comparedPosts >= MIN_COMPARED_POSTS,
    needed: MIN_COMPARED_POSTS,
    platforms,
    leader,
    posts: posts.slice(0, 10),
    summary,
  }
}
