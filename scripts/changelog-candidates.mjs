#!/usr/bin/env node
/**
 * List what reached production since the last changelog entry.
 *
 * The weekly changelog routine starts here: it reads this, writes one entry in
 * `content/changelog/{en,es}/`, and opens a PR. Review happens on that diff.
 *
 * "Since the last entry" is the newest `through:` sha in the English entries,
 * not a date. A date would either repeat the commits merged on that day or
 * skip the ones merged after the entry was written. The range is
 * `<through>..origin/main`, because only `main` is production; dev holds work
 * nobody can use yet.
 *
 * Commits are split, not filtered. Conventional types that cannot be user-facing
 * (chore, ci, test, docs, refactor...) are dropped. Of the feat/fix/perf that
 * remain, scopes that are almost always internal or marketing go to `skipped`
 * with the reason, so whoever writes the entry still sees them and can pull
 * one back. A setup guide in `automate` is sometimes news, usually not.
 *
 * Usage:
 *   node scripts/changelog-candidates.mjs          # readable
 *   node scripts/changelog-candidates.mjs --json   # for the routine
 *   node scripts/changelog-candidates.mjs --ref origin/dev
 *
 * Run `git fetch origin` first; this reads what is local.
 *
 * Zero dependencies, like the other scripts here that a bare step may run.
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const ENTRIES = join(repoRoot, 'content/changelog/en')

const args = process.argv.slice(2)
const asJson = args.includes('--json')
const refAt = args.indexOf('--ref')
const ref = refAt >= 0 ? args[refAt + 1] : 'origin/main'

/** Conventional types that never describe something a user can see. */
const NOT_USER_FACING = new Set(['chore', 'ci', 'test', 'docs', 'refactor', 'build', 'style', 'revert', 'seo'])

/**
 * Scopes of feat/fix/perf that are usually internal or marketing-site work.
 * Skipped with a reason rather than dropped.
 */
const USUALLY_SKIPPED = {
  seo: 'marketing site',
  blog: 'marketing site',
  landing: 'marketing site',
  marketing: 'marketing site',
  compare: 'marketing site',
  automate: 'marketing site (setup guides are sometimes news)',
  walkthroughs: 'marketing site',
  testimonial: 'marketing site',
  analytics: 'internal',
  posthog: 'internal',
  observability: 'internal',
  lifecycle: 'internal email',
  emails: 'internal email',
  infra: 'internal',
  terraform: 'internal',
  deps: 'internal',
  build: 'internal',
  ci: 'internal',
  dev: 'internal',
  test: 'internal',
  'chatgpt-app': 'app review',
  changelog: 'the changelog itself',
}

function latestThrough() {
  const files = readdirSync(ENTRIES)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .reverse()
  for (const f of files) {
    const m = /^through:\s*["']?([0-9a-f]{7,40})["']?\s*$/m.exec(readFileSync(join(ENTRIES, f), 'utf8'))
    if (m) return { sha: m[1], file: f }
  }
  return null
}

function git(...a) {
  return execFileSync('git', a, { cwd: repoRoot, encoding: 'utf8' }).trim()
}

const from = latestThrough()
if (!from) {
  console.error('No entry in content/changelog/en has a `through:` sha. Add one to the newest entry.')
  process.exit(1)
}

const head = git('rev-parse', '--short', ref)
const log = git('log', `${from.sha}..${ref}`, '--no-merges', '--date=short', '--format=%h%x09%ad%x09%s')
const commits = log
  ? log.split('\n').map((line) => {
      const [sha, date, subject] = line.split('\t')
      const m = /^(\w+)(?:\(([^)]+)\))?!?:\s*(.*)$/.exec(subject)
      const pr = /\(#(\d+)\)\s*$/.exec(subject)?.[1] ?? null
      return { sha, date, subject, type: m?.[1] ?? null, scope: m?.[2] ?? null, pr }
    })
  : []

const candidates = []
const skipped = []
for (const c of commits) {
  if (!c.type || NOT_USER_FACING.has(c.type)) continue
  const reason = c.scope && USUALLY_SKIPPED[c.scope]
  if (reason) skipped.push({ ...c, reason })
  else candidates.push(c)
}

const result = { since: from.sha, sinceEntry: from.file, through: head, ref, candidates, skipped }

if (asJson) {
  console.log(JSON.stringify(result, null, 2))
} else {
  console.log(`${ref} ${from.sha}..${head} (last entry: ${from.file})\n`)
  if (candidates.length === 0) console.log('Nothing user-facing since the last entry.')
  for (const c of candidates) console.log(`  ${c.date}  ${c.subject}`)
  if (skipped.length) {
    console.log(`\nSkipped (${skipped.length}):`)
    for (const c of skipped) console.log(`  ${c.date}  ${c.subject}  [${c.reason}]`)
  }
  console.log(`\nNew entry's through: ${head}`)
}
