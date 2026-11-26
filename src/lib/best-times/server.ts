import { getAdminDb } from '@/lib/firebase-admin'
import { isInternalEmail } from '@/lib/internal-accounts'
import type { ScheduledPost } from '@/types/database'
import { bestTimesForAccount, median, postLifts, type Benchmark, type BenchmarkCells, type BestTimes } from './engine'

/**
 * Loading, the nightly benchmark, and one account's best times, server side.
 *
 * The benchmark is one document, `benchmarks/best_times`, rebuilt each night
 * by the daily rollup (cron/daily-rollup). It pools every non-internal
 * account's post lifts per platform, hour and weekday, and keeps a cell only
 * when at least MIN_ACCOUNTS distinct accounts posted in it. Each account
 * gets one vote per cell (its own median lift there), so one prolific account
 * cannot make a platform's benchmark its own, and no cell describes a single
 * account. A platform's benchmark fills in as accounts post there, with the
 * published study standing in meanwhile.
 */

const BENCHMARK_DOC = 'benchmarks/best_times'
/** Distinct accounts a cell needs before it is published as a benchmark. */
export const MIN_ACCOUNTS = 5
/** How far back posts are read. Posting habits and feeds drift. */
const WINDOW_DAYS = 180

const adminDb = getAdminDb()

function toDate(value: unknown): Date | undefined {
  if (!value) return undefined
  if (value instanceof Date) return value
  const fromTimestamp = (value as { toDate?: () => Date }).toDate?.()
  if (fromTimestamp) return fromTimestamp
  const parsed = new Date(value as string)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed
}

function hydrate(doc: FirebaseFirestore.QueryDocumentSnapshot): ScheduledPost {
  const data = doc.data()
  return {
    id: doc.id,
    ...data,
    publishedAt: toDate(data.publishedAt),
    scheduledFor: toDate(data.scheduledFor) ?? new Date(0),
  } as ScheduledPost
}

function since(days: number): Date {
  return new Date(Date.now() - days * 86_400_000)
}

/** A workspace's published posts from the window. Uses the (workspaceId, status, publishedAt) index. */
export async function loadPublishedPosts(workspaceId: string): Promise<ScheduledPost[]> {
  const snapshot = await adminDb
    .collection('posts')
    .where('workspaceId', '==', workspaceId)
    .where('status', '==', 'published')
    .where('publishedAt', '>=', since(WINDOW_DAYS))
    .orderBy('publishedAt', 'desc')
    .limit(500)
    .get()
  return snapshot.docs.map(hydrate).filter((p) => !p.deletedAt)
}

/** The workspace's own timezone, if it set one. */
export async function workspaceTimezone(workspaceId: string): Promise<string | undefined> {
  const doc = await adminDb.collection('workspaces').doc(workspaceId).get()
  const tz = doc.data()?.settings?.defaultPostingSchedule?.timezone
  return typeof tz === 'string' && isValidTimezone(tz) ? tz : undefined
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    // error-reporting: log-only — an unknown zone name is a bad input, answered by falling back
    return false
  }
}

let cached: { at: number; value: Benchmark | null } | null = null
const CACHE_MS = 60 * 60 * 1000

/** The stored benchmark, cached for an hour per instance (it changes nightly). */
export async function getBenchmark(): Promise<Benchmark | null> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value
  const doc = await adminDb.doc(BENCHMARK_DOC).get()
  const value = (doc.data()?.platforms as Benchmark | undefined) ?? null
  cached = { at: Date.now(), value }
  return value
}

/**
 * One account's best times. Timezone: the caller's (the viewer's browser),
 * else the workspace's, else UTC.
 */
export async function bestTimesFor(
  workspaceId: string,
  account: { id: string; platform: string },
  timezone?: string,
): Promise<BestTimes> {
  const [posts, benchmark, wsTz] = await Promise.all([
    loadPublishedPosts(workspaceId),
    getBenchmark(),
    timezone && isValidTimezone(timezone) ? Promise.resolve(undefined) : workspaceTimezone(workspaceId),
  ])
  const tz = timezone && isValidTimezone(timezone) ? timezone : wsTz ?? 'UTC'
  return bestTimesForAccount(posts, account, tz, benchmark)
}

export interface BenchmarkRun {
  posts: number
  accounts: number
  cells: number
  platforms: string[]
}

/** One non-internal workspace's published posts, with the zone its times are read in. */
export interface PooledWorkspace {
  timezone: string
  posts: ScheduledPost[]
}

/**
 * Every non-internal workspace's published posts from the last `WINDOW_DAYS`,
 * for the nightly pooled benchmarks (best times here, content benchmarks in
 * `content-benchmarks/server.ts`). Loaded once a night and shared, so the two
 * benchmarks cost one read of the posts, not two. A workspace whose owner is
 * internal (`isInternalEmail`: our domain and our own accounts) or
 * whose document is gone is left out.
 */
export async function loadBenchmarkPool(): Promise<PooledWorkspace[]> {
  const snapshot = await adminDb.collection('posts').where('publishedAt', '>=', since(WINDOW_DAYS)).get()
  const byWorkspace = new Map<string, ScheduledPost[]>()
  for (const doc of snapshot.docs) {
    const post = hydrate(doc)
    if (post.status !== 'published' || post.deletedAt || !post.workspaceId) continue
    byWorkspace.set(post.workspaceId, [...(byWorkspace.get(post.workspaceId) ?? []), post])
  }

  const pool: PooledWorkspace[] = []
  const ownerEmails = new Map<string, string | undefined>()
  for (const [workspaceId, posts] of byWorkspace) {
    const ws = (await adminDb.collection('workspaces').doc(workspaceId).get()).data()
    if (!ws) continue
    const ownerId = typeof ws.ownerId === 'string' ? ws.ownerId : undefined
    if (ownerId && !ownerEmails.has(ownerId)) {
      const user = await adminDb.collection('users').doc(ownerId).get()
      ownerEmails.set(ownerId, user.data()?.email)
    }
    if (ownerId && isInternalEmail(ownerEmails.get(ownerId))) continue
    const tzRaw = ws.settings?.defaultPostingSchedule?.timezone
    pool.push({ timezone: typeof tzRaw === 'string' && isValidTimezone(tzRaw) ? tzRaw : 'UTC', posts })
  }
  return pool
}

/** Rebuild `benchmarks/best_times` from the pool (`loadBenchmarkPool`). */
export async function computeAndStoreBenchmark(pool: PooledWorkspace[]): Promise<BenchmarkRun> {
  // platform -> "h:9" / "d:2" -> account -> lifts
  const cells = new Map<string, Map<string, Map<string, number[]>>>()
  const accountsSeen = new Set<string>()
  let posts = 0

  for (const { timezone: tz, posts: workspacePosts } of pool) {
    for (const lift of postLifts(workspacePosts, tz)) {
      if (!lift.platform || !lift.accountId) continue
      posts++
      accountsSeen.add(lift.accountId)
      const platform = cells.get(lift.platform) ?? new Map<string, Map<string, number[]>>()
      cells.set(lift.platform, platform)
      for (const key of [`h:${lift.hour}`, `d:${lift.day}`]) {
        const cell = platform.get(key) ?? new Map<string, number[]>()
        platform.set(key, cell)
        cell.set(lift.accountId, [...(cell.get(lift.accountId) ?? []), lift.lift])
      }
    }
  }

  const platforms: Record<string, BenchmarkCells> = {}
  let kept = 0
  for (const [platform, byKey] of cells) {
    const out: BenchmarkCells = { hours: {}, days: {} }
    for (const [key, byAccount] of byKey) {
      if (byAccount.size < MIN_ACCOUNTS) continue
      const votes = [...byAccount.values()].map((lifts) => median(lifts) as number)
      const lift = median(votes)
      if (lift === null) continue
      const [kind, index] = key.split(':')
      ;(kind === 'h' ? out.hours : out.days)[index] = { lift, accounts: byAccount.size }
      kept++
    }
    if (Object.keys(out.hours).length + Object.keys(out.days).length > 0) platforms[platform] = out
  }

  await adminDb.doc(BENCHMARK_DOC).set({
    computedAt: new Date(),
    minAccounts: MIN_ACCOUNTS,
    windowDays: WINDOW_DAYS,
    platforms,
  })
  cached = null
  return { posts, accounts: accountsSeen.size, cells: kept, platforms: Object.keys(platforms) }
}
