#!/usr/bin/env node
/**
 * Copy the canonical platform rules into the agent-service tree.
 *
 * `src/lib/platforms/common/platform-rules.json` is the single source of truth
 * for what each platform accepts. The Python MCP server needs the same data,
 * but it cannot import it: the agent image's Docker build context is
 * `agent-service/` alone (the infrastructure repo → `docker build -f
 * agent-service/Dockerfile … agent-service`), so nothing outside that directory
 * is COPY-able.
 *
 * More importantly, the two Cloud Build triggers partition the repo — the agent
 * trigger fires on `agent-service/**` and the app trigger explicitly ignores it.
 * A single shared file at the repo root would rebuild the app and never rebuild
 * the agent, which is worse than the duplication it set out to remove: one
 * source of truth, and one service permanently serving stale rules.
 *
 * So the mirror is committed, and a commit that changes the rules touches both
 * paths and fires both triggers. `test_platform_rules_sync.py` fails the build
 * if someone edits the canonical file and forgets to run this.
 *
 * Usage:
 *   node scripts/generate-platform-rules.mjs           # write the mirrors
 *   node scripts/generate-platform-rules.mjs --check   # exit 1 if it is stale
 *
 * Zero dependencies on purpose — it has to run in a bare `node:20` Cloud Build
 * step with no `npm ci`.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const CANONICAL = join(repoRoot, 'src/lib/platforms/common/platform-rules.json')
const MIRROR = join(repoRoot, 'agent-service/app/mcp/platform_rules.json')

const HEADER_NOTE =
  'GENERATED FILE — do not edit. Source: src/lib/platforms/common/platform-rules.json. ' +
  'Regenerate with `npm run platform-rules`.'

// Re-serialise rather than copying bytes so formatting can never be the thing
// that differs, and so the note is attached to the data itself — a Python
// reader of this file has no other way to learn it is generated.
const canonical = JSON.parse(readFileSync(CANONICAL, 'utf8'))

const outputs = [
  {
    path: MIRROR,
    // Re-serialise rather than copying bytes so formatting can never be the
    // thing that differs, and so the note is attached to the data itself — a
    // Python reader of this file has no other way to learn it is generated.
    contents:
      JSON.stringify({ _generated: HEADER_NOTE, ...canonical }, null, 2) + '\n',
  },
]

const check = process.argv.includes('--check')
const stale = outputs.filter((out) => {
  let actual = null
  try {
    actual = readFileSync(out.path, 'utf8')
  } catch {
    // Missing is stale.
  }
  return actual !== out.contents
})

if (stale.length === 0) {
  if (!check) console.log('platform rules mirrors already up to date')
  process.exit(0)
}

if (check) {
  console.error(
    `${stale.map((out) => out.path).join('\n')}\n` +
      'is stale. The canonical rules changed without regenerating the ' +
      'agent-service copies, which would deploy the two services with ' +
      'different rules.\n' +
      'Fix: npm run platform-rules && git add ' +
      outputs.map((out) => out.path.replace(repoRoot + '/', '')).join(' ')
  )
  process.exit(1)
}

for (const out of stale) {
  writeFileSync(out.path, out.contents, 'utf8')
  console.log(`wrote ${out.path}`)
}
