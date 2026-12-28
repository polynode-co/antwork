#!/usr/bin/env node
/**
 * Refresh the figures of the `/automate` original-data block
 * (`src/lib/automate-data-block.json`, read by `src/lib/automate-data-block.ts`).
 *
 * Read-only: one HogQL query over PostHog's server-side `post_published`
 * (one event per post that reached the network), internal accounts excluded,
 * the same source and filter as `/live`. Totals only: the query groups by
 * network and week and returns counts, never an id, account or text.
 *
 * Usage:
 *   npm run automate:data-block                      # print, as of today (UTC)
 *   npm run automate:data-block -- 2026-12-12        # print, as of that day
 *   npm run automate:data-block -- --write           # rewrite the JSON
 *
 * "As of" a day D: the last 30 days are D-30 .. D-1, and the weeks are the
 * seven complete Monday-to-Sunday weeks before the week holding D, all UTC.
 * A network whose 30-day total is under 50 posts is reported and the JSON is
 * left as it is: the page never shows a figure counted from fewer posts.
 * Weeks under 50 are written as counted; the page shows them as "<50".
 *
 * Environment (read from `.env` when not already set):
 *   POSTHOG_QUERY_API_KEY or POSTHOG_PERSONAL_API_KEY   a key with `query:read`
 *   POSTHOG_PROJECT_ID                                  the project to read
 *   POSTHOG_API_HOST                                    defaults to https://eu.posthog.com
 *
 * Zero dependencies, like the other PostHog scripts.
 */
import { existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
export const JSON_PATH = join(repoRoot, 'src/lib/automate-data-block.json')

/** The platforms of `DATA_BLOCK_PAGES` in `src/lib/automate-data-block.ts` (a test keeps them equal). */
export const PLATFORMS = ['facebook', 'linkedin', 'x', 'youtube']
export const MIN_POSTS = 50
export const WEEKS = 7

const NOT_INTERNAL = '(properties.is_internal IS NULL OR properties.is_internal != true)'
const DAY = "toDate(toTimeZone(timestamp, 'UTC'))"

/** The HogQL for one "as of" day: per-week counts, then each network's 30-day total. */
export function buildQuery(asOf) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new Error(`not a date: ${asOf}`)
  const where = `event = 'post_published' AND ${NOT_INTERNAL} AND properties.platform IN (${PLATFORMS.map((p) => `'${p}'`).join(', ')})`
  const weekStart = `toStartOfWeek(toDate('${asOf}'), 1)`
  return [
    `SELECT properties.platform AS p, toString(toStartOfWeek(${DAY}, 1)) AS bucket, count() AS n FROM events`,
    `WHERE ${where} AND ${DAY} >= ${weekStart} - INTERVAL ${WEEKS} WEEK AND ${DAY} < ${weekStart}`,
    'GROUP BY p, bucket',
    'UNION ALL',
    `SELECT properties.platform AS p, 'last30' AS bucket, count() AS n FROM events`,
    `WHERE ${where} AND ${DAY} >= toDate('${asOf}') - INTERVAL 30 DAY AND ${DAY} < toDate('${asOf}')`,
    'GROUP BY p',
    'LIMIT 500',
  ].join('\n')
}

const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The Monday starts of the `WEEKS` complete weeks before the week holding `asOf`, oldest first. */
export function weekStarts(asOf) {
  const dow = (new Date(`${asOf}T00:00:00Z`).getUTCDay() + 6) % 7
  const monday = addDays(asOf, -dow)
  return Array.from({ length: WEEKS }, (_, i) => addDays(monday, -7 * (WEEKS - i)))
}

/** Rows `[platform, bucket, count]` into the JSON file's shape, plus the networks too thin to show. */
export function toDataFile(rows, asOf) {
  const platforms = {}
  const tooFew = []
  for (const p of PLATFORMS) {
    const count = (bucket) => Number(rows.find((r) => r[0] === p && r[1] === bucket)?.[2] ?? 0)
    const last30 = count('last30')
    if (last30 < MIN_POSTS) tooFew.push(p)
    platforms[p] = { last30, weeks: weekStarts(asOf).map((start) => ({ start, posts: count(start) })) }
  }
  return {
    file: { generatedOn: asOf, last30: { from: addDays(asOf, -30), to: addDays(asOf, -1) }, platforms },
    tooFew,
  }
}

async function main() {
  const [asOfArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
  const write = process.argv.includes('--write')
  const asOf = asOfArg ?? new Date().toISOString().slice(0, 10)

  const envFile = join(repoRoot, '.env')
  if (existsSync(envFile)) process.loadEnvFile(envFile)
  const host = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '')
  const project = process.env.POSTHOG_PROJECT_ID
  const key = process.env.POSTHOG_QUERY_API_KEY || process.env.POSTHOG_PERSONAL_API_KEY
  if (!project || !key) {
    console.error('Set POSTHOG_PROJECT_ID and POSTHOG_QUERY_API_KEY (or POSTHOG_PERSONAL_API_KEY), a key with query:read.')
    process.exit(2)
  }

  const res = await fetch(`${host}/api/projects/${project}/query/`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query: buildQuery(asOf) }, name: 'automate-data-block' }),
  })
  if (!res.ok) throw new Error(`PostHog query → ${res.status} ${(await res.text()).slice(0, 300)}`)
  const { results = [] } = await res.json()
  const { file, tooFew } = toDataFile(results, asOf)

  console.log(JSON.stringify(file, null, 2))
  if (tooFew.length) {
    console.error(`\nUnder ${MIN_POSTS} posts in the last 30 days: ${tooFew.join(', ')}. Not written; take that page out of DATA_BLOCK_PAGES instead.`)
    process.exit(1)
  }
  if (write) {
    writeFileSync(JSON_PATH, `${JSON.stringify(file, null, 2)}\n`)
    console.log(`\nWrote ${JSON_PATH}`)
  } else {
    console.log('\nDry run. Add --write to update the JSON.')
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err.message)
    process.exit(1)
  })
}
