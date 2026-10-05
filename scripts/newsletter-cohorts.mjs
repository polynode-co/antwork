#!/usr/bin/env node
/**
 * Build the month's audiences for the segmented changelog email.
 *
 * The email goes out once per activation segment (see
 * `src/lib/emails/changelog.ts`), each to a static PostHog cohort. This fills
 * those cohorts from `config/posthog/newsletter-segments.sql`, so who-gets-what
 * is versioned and reviewed in git rather than living only inside four cohorts
 * someone made by hand in the PostHog UI.
 *
 * Usage:
 *   npm run newsletter:cohorts -- 2026-10            # dry run: segment sizes
 *   npm run newsletter:cohorts -- 2026-10 --create   # create the four cohorts
 *
 * Static, not dynamic, on purpose: a send goes to the people who were in the
 * segment when you looked, and a cohort that keeps recalculating would move
 * under a broadcast that is half set up. Rebuild each month instead. An
 * existing cohort with the same name is left alone, so re-running is safe.
 *
 * Not Terraform, on purpose: the provider's `posthog_cohort` cannot fill a
 * static cohort from a query, and an event-only dynamic definition misfiles
 * everyone who signed up before server-side events existed (2026-08).
 *
 * Environment:
 *   POSTHOG_PERSONAL_API_KEY   required: `query:read`, plus `cohort:write` for --create
 *   POSTHOG_PROJECT_ID         required: the PostHog project to read
 *   POSTHOG_HOST               defaults to https://eu.posthog.com
 *
 * Zero dependencies, like the other PostHog scripts.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
export const SQL_PATH = join(repoRoot, 'config/posthog/newsletter-segments.sql')

/** Must equal SEGMENTS in src/lib/changelog-shared.ts (a test checks). */
export const SEGMENTS = ['no_account', 'no_ai', 'not_shipped', 'active']

const MEMBER_SELECT = /SELECT uid AS distinct_id FROM seg WHERE segment = '\{segment\}'\s*$/

export function segmentQuery(sql, segment) {
  if (!SEGMENTS.includes(segment)) throw new Error(`unknown segment ${segment}`)
  if (!MEMBER_SELECT.test(sql)) throw new Error('newsletter-segments.sql must end with the {segment} member SELECT')
  // Only in the final SELECT: the placeholder's name also appears in the file's comments.
  return sql.replace(MEMBER_SELECT, `SELECT uid AS distinct_id FROM seg WHERE segment = '${segment}'\n`)
}

/** The same SQL, ending in one row per segment with how many people PostHog can reach. */
export function sizesQuery(sql) {
  if (!MEMBER_SELECT.test(sql)) throw new Error('newsletter-segments.sql must end with the {segment} member SELECT')
  return sql.replace(
    MEMBER_SELECT,
    'SELECT seg.segment AS segment, count() AS people FROM seg JOIN raw_person_distinct_ids pdi ON pdi.distinct_id = seg.uid GROUP BY segment ORDER BY segment',
  )
}

export function cohortName(month, segment) {
  return `Changelog ${month} · ${segment}`
}

async function main() {
  const [month] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
  const create = process.argv.includes('--create')
  if (!/^\d{4}-\d{2}$/.test(month ?? '')) {
    console.error('usage: npm run newsletter:cohorts -- YYYY-MM [--create]')
    process.exit(2)
  }

  const HOST = (process.env.POSTHOG_HOST || 'https://eu.posthog.com').replace(/\/$/, '')
  const PROJECT = process.env.POSTHOG_PROJECT_ID
  const KEY = process.env.POSTHOG_PERSONAL_API_KEY
  if (!KEY) {
    console.error(`POSTHOG_PERSONAL_API_KEY is not set. Create one at ${HOST}/settings/user-api-keys`)
    process.exit(2)
  }

  async function api(method, path, body) {
    const res = await fetch(`${HOST}/api/projects/${PROJECT}${path}`, {
      method,
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${(await res.text()).slice(0, 300)}`)
    return res.json()
  }

  const sql = readFileSync(SQL_PATH, 'utf8')

  const sizes = await api('POST', '/query/', { query: { kind: 'HogQLQuery', query: sizesQuery(sql) } })
  const bySegment = Object.fromEntries((sizes.results ?? []).map(([segment, people]) => [segment, people]))
  console.log(`Segments for ${month} (people PostHog can reach):`)
  for (const segment of [...SEGMENTS, 'opted_out']) {
    console.log(`  ${segment.padEnd(12)} ${bySegment[segment] ?? 0}${segment === 'opted_out' ? '  (not sent)' : ''}`)
  }

  if (!create) {
    console.log('\nDry run. Add --create to make the cohorts.')
    return
  }

  for (const segment of SEGMENTS) {
    const name = cohortName(month, segment)
    const existing = await api('GET', `/cohorts/?search=${encodeURIComponent(name)}`)
    const match = (existing.results ?? []).find((c) => c.name === name && !c.deleted)
    if (match) {
      console.log(`  exists   ${name}  ${HOST}/project/${PROJECT}/cohorts/${match.id}`)
      continue
    }
    const cohort = await api('POST', '/cohorts/', {
      name,
      description: `Static snapshot for the ${month} changelog email, segment ${segment}. Built by scripts/newsletter-cohorts.mjs from config/posthog/newsletter-segments.sql.`,
      is_static: true,
      query: { kind: 'HogQLQuery', query: segmentQuery(sql, segment) },
    })
    console.log(`  created  ${name}  ${HOST}/project/${PROJECT}/cohorts/${cohort.id}`)
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err.message)
    process.exit(1)
  })
}
