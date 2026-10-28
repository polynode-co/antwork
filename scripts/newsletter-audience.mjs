#!/usr/bin/env node
/**
 * Build the month's audience for the "what's new" email.
 *
 * One static PostHog cohort, filled from `config/posthog/newsletter-audience.sql`,
 * so who gets the email is versioned and reviewed in git rather than living
 * only inside a cohort someone made by hand in the PostHog UI. The email itself
 * is one version for everyone (`src/lib/emails/changelog.ts`).
 *
 * Usage:
 *   npm run newsletter:audience -- 2026-10            # dry run: audience size
 *   npm run newsletter:audience -- 2026-10 --create   # create the cohort
 *
 * Static, not dynamic, on purpose: a send goes to the people who were in the
 * audience when you looked, and a cohort that keeps recalculating would move
 * under a broadcast that is half set up. Rebuild each month instead. An
 * existing cohort with the same name is left alone, so re-running is safe.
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
export const SQL_PATH = join(repoRoot, 'config/posthog/newsletter-audience.sql')

/** The same SQL, counting the people PostHog can reach (has a person for the uid). */
export function sizeQuery(sql) {
  return `SELECT count(DISTINCT a.distinct_id) AS people FROM (${sql.replace(/;\s*$/, '')}) a JOIN raw_person_distinct_ids pdi ON pdi.distinct_id = a.distinct_id`
}

export function cohortName(month) {
  return `Changelog ${month} · everyone`
}

async function main() {
  const [month] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
  const create = process.argv.includes('--create')
  if (!/^\d{4}-\d{2}$/.test(month ?? '')) {
    console.error('usage: npm run newsletter:audience -- YYYY-MM [--create]')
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

  const sizes = await api('POST', '/query/', { query: { kind: 'HogQLQuery', query: sizeQuery(sql) } })
  console.log(`Audience for ${month}: ${sizes.results?.[0]?.[0] ?? 0} people PostHog can reach`)

  if (!create) {
    console.log('\nDry run. Add --create to make the cohort.')
    return
  }

  const name = cohortName(month)
  const existing = await api('GET', `/cohorts/?search=${encodeURIComponent(name)}`)
  const match = (existing.results ?? []).find((c) => c.name === name && !c.deleted)
  if (match) {
    console.log(`  exists   ${name}  ${HOST}/project/${PROJECT}/cohorts/${match.id}`)
    return
  }
  const cohort = await api('POST', '/cohorts/', {
    name,
    description: `Static snapshot for the ${month} "what's new" email. Built by scripts/newsletter-audience.mjs from config/posthog/newsletter-audience.sql.`,
    is_static: true,
    query: { kind: 'HogQLQuery', query: sql },
  })
  console.log(`  created  ${name}  ${HOST}/project/${PROJECT}/cohorts/${cohort.id}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err.message)
    process.exit(1)
  })
}
