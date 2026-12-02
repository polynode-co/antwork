#!/usr/bin/env node
/**
 * Keep the lifecycle emails PostHog sends identical to this repo's.
 *
 * The copy lives in `src/lib/emails/lifecycle/`, renders into
 * `config/posthog/email-templates.json` (a unit test keeps that file current),
 * and this script is the half that reaches PostHog. Git is the only writer:
 * edit an email in PostHog's editor and the next deploy puts the repo's
 * version back.
 *
 * Usage:
 *   node scripts/sync-posthog-email-templates.mjs           # check; exit 1 on drift
 *   node scripts/sync-posthog-email-templates.mjs --apply   # push what differs, then publish
 *
 * `--apply` runs in the prd app deploy, after the new revision serves traffic,
 * so the logos and links new copy points at already exist. It writes each
 * drifted email into its workflow step (the copy that sends, not the library
 * template) and publishes the workflow, refusing when the workflow has someone
 * else's unpublished draft or the publish would change more than content. See
 * `src/lib/emails/posthog-sync.ts`.
 *
 * Environment:
 *   POSTHOG_PERSONAL_API_KEY   required; `hog_flow:read`, plus `hog_flow:write` for --apply
 *   POSTHOG_PROJECT_ID         the project whose workflows send the emails; without it the
 *                              sync is skipped (exit 0), so a deploy never fails on it
 *   POSTHOG_HOST               defaults to https://eu.posthog.com
 *
 * No npm dependencies: it runs in a bare `node:24` step with no `npm ci`, and
 * imports the TypeScript core through Node's built-in type stripping.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { postHogApi, syncLifecycleEmails } from '../src/lib/emails/posthog-sync.ts'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const ARTIFACT = join(repoRoot, 'config/posthog/email-templates.json')

const HOST = process.env.POSTHOG_HOST || 'https://eu.posthog.com'
const PROJECT = process.env.POSTHOG_PROJECT_ID
// The prd deploy passes the source-map key, which also carries the hog_flow scopes.
const KEY = process.env.POSTHOG_PERSONAL_API_KEY || process.env.POSTHOG_CLI_API_KEY
const apply = process.argv.includes('--apply')

if (!PROJECT) {
  console.log('POSTHOG_PROJECT_ID is not set: lifecycle email sync skipped; the templates already in PostHog stay as they are.')
  process.exit(0)
}

if (!KEY) {
  console.error(
    'POSTHOG_PERSONAL_API_KEY is not set. Create a personal API key with `hog_flow:read`' +
      ` (and \`hog_flow:write\` for --apply) at ${HOST}/settings/user-api-keys`
  )
  process.exit(2)
}

const { templates } = JSON.parse(readFileSync(ARTIFACT, 'utf8'))
const results = await syncLifecycleEmails(templates, postHogApi({ host: HOST, projectId: PROJECT, key: KEY }), {
  apply,
})

const MARK = { in_sync: '✔', updated: '↻', unpublished: '○', drifted: '✖', library_only: '✖', error: '✖' }
for (const r of results) {
  console.log(`${MARK[r.status]} ${r.key} — ${r.status}${r.problems.length ? `: ${r.problems.join(', ')}` : ''}`)
}

const bad = results.filter((r) => ['drifted', 'library_only', 'error'].includes(r.status))
const updated = results.filter((r) => r.status === 'updated').length
if (bad.length > 0) {
  console.error(
    `\n${bad.length} of ${results.length} lifecycle emails are not in sync with this repo.` +
      (apply ? '' : '\nPush them with: node scripts/sync-posthog-email-templates.mjs --apply')
  )
  process.exit(1)
}
console.log(`\nAll lifecycle emails match this repo${updated ? ` (${updated} updated and published)` : ''}.`)
