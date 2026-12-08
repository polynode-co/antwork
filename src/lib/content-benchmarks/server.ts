import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'
import type { PooledWorkspace } from '@/lib/best-times/server'
import {
  MIN_ACCOUNTS,
  WINDOW_DAYS,
  computeContentBenchmarks,
  postingCadences,
  sampleOf,
  type BenchmarkGroup,
  type BenchmarkSample,
  type MetricStats,
} from './engine'

/**
 * Where the content benchmarks go: one `content_benchmark` event per group in
 * PostHog, captured server side on one fixed distinct id with no person
 * (`$process_person_profile: false`), `is_internal` false. Each night's run
 * shares a `run_date`, so the latest set is
 *
 *   SELECT properties FROM events
 *   WHERE event = 'content_benchmark'
 *     AND properties.run_date = (SELECT max(properties.run_date) FROM events WHERE event = 'content_benchmark')
 *
 * PostHog, not a Firestore document: the readers are bots writing blog posts,
 * and they already read PostHog; nothing in the app reads these numbers.
 */
const DISTINCT_ID = 'antwork-content-benchmarks'

export interface ContentBenchmarkRun {
  runDate: string
  posts: number
  accounts: number
  groups: number
  dropped: number
}

/** The flat event properties for one group: platform, split, counts, statistics. Nothing else. */
export function eventProperties(group: BenchmarkGroup, runDate: string): Record<string, string | number | null> {
  const flat = (prefix: string, s: MetricStats | null) => ({
    [`${prefix}_median`]: s?.median ?? null,
    [`${prefix}_p75`]: s?.p75 ?? null,
    [`${prefix}_accounts`]: s?.accounts ?? null,
  })
  return {
    run_date: runDate,
    window_days: WINDOW_DAYS,
    min_accounts: MIN_ACCOUNTS,
    platform: group.platform,
    dimension: group.dimension,
    value: group.value,
    accounts: group.accounts,
    posts: group.posts,
    views_basis: group.viewsBasis,
    ...flat('views', group.views),
    ...flat('reach', group.reach),
    ...flat('engagement_rate', group.engagementRate),
  }
}

/** Compute the benchmarks from the nightly pool and send one event per published group. */
export async function computeAndSendContentBenchmarks(
  pool: PooledWorkspace[],
  now = new Date(),
): Promise<ContentBenchmarkRun> {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000)
  const cadences = postingCadences(
    pool.flatMap((w) => w.posts),
    since,
    now,
  )
  const samples: BenchmarkSample[] = []
  for (const { timezone, posts } of pool) {
    for (const post of posts) {
      const sample = sampleOf(post, timezone, since, cadences)
      if (sample) samples.push(sample)
    }
  }
  const result = computeContentBenchmarks(samples)
  const runDate = now.toISOString().slice(0, 10)
  for (const group of result.groups) {
    await captureServer(DISTINCT_ID, EVENTS.CONTENT_BENCHMARK, {
      ...eventProperties(group, runDate),
      $process_person_profile: false,
    })
  }
  return { runDate, posts: result.posts, accounts: result.accounts, groups: result.groups.length, dropped: result.dropped }
}
