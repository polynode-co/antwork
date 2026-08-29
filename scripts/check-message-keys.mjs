#!/usr/bin/env node
/**
 * Refuse a commit that deletes translation keys it did not mean to delete.
 *
 * Why this exists: several sessions share this one working tree, and more than
 * one of them edits `src/messages/*.json` by rewriting the whole file from an
 * in-memory copy. When that copy was loaded before a peer's branch merged, the
 * rewrite silently reverts the peer's keys. It happened three times in two
 * days — #964 took 28 `docsCli` keys, #967 took those 28 again plus
 * `contact.form.rateLimited` — and each time the page rendered empty boxes
 * because `createTranslator` returns '' for a missing path instead of throwing.
 *
 * Nothing in the pipeline catches it. There is no CI on a PR or on a merge to
 * dev, `i18n-parity` compares en against es and both get clobbered together,
 * and `next build` neither type-checks a JSON key nor knows one is expected.
 * The commit is the last point where the mistake is still cheap.
 *
 * So: list every key the commit removes, and stop. Deleting keys is normal
 * when a page is rewritten — the point is that the author should see the list
 * and recognise it. Seven keys for a CTA you just replaced is right; those
 * seven plus twenty-nine from three namespaces you never opened is the bug.
 *
 * Deliberate override, once the list has been read:
 *   ALLOW_MESSAGE_KEY_DELETION=1 git commit ...
 */

import { execFileSync } from 'node:child_process'

const FILES = ['src/messages/en.json', 'src/messages/es.json']

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

/** Every leaf as a dotted path. Arrays are leaves — their contents are copy,
 *  not keys, and a reordered array is not a deletion. */
function flatten(value, prefix = '', out = new Set()) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) {
      flatten(v, prefix ? `${prefix}.${k}` : k, out)
    }
  } else if (prefix) {
    out.add(prefix)
  }
  return out
}

function readRev(rev, file) {
  try {
    return JSON.parse(git(['show', `${rev}:${file}`]))
  } catch {
    return null
  }
}

function readStaged(file) {
  try {
    return JSON.parse(git(['show', `:${file}`]))
  } catch {
    return null
  }
}

const staged = git(['diff', '--cached', '--name-only']).split('\n').filter(Boolean)
const touched = FILES.filter((f) => staged.includes(f))
if (touched.length === 0) process.exit(0)

if (process.env.ALLOW_MESSAGE_KEY_DELETION === '1') process.exit(0)

const removals = []
for (const file of touched) {
  const before = readRev('HEAD', file)
  const after = readStaged(file)
  if (!before || !after) continue
  const beforeKeys = flatten(before)
  const afterKeys = flatten(after)
  for (const key of beforeKeys) {
    if (!afterKeys.has(key)) removals.push({ file, key })
  }
}

if (removals.length === 0) process.exit(0)

const byNamespace = new Map()
for (const { key } of removals) {
  const ns = key.split('.')[0]
  byNamespace.set(ns, (byNamespace.get(ns) ?? 0) + 1)
}

const lines = [
  '',
  `  This commit removes ${removals.length} translation key${removals.length === 1 ? '' : 's'}.`,
  '',
  '  Namespaces affected:',
  ...[...byNamespace.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([ns, n]) => `    ${ns} (${n})`),
  '',
  '  Keys:',
  ...[...new Set(removals.map((r) => r.key))].sort().map((k) => `    - ${k}`),
  '',
  '  If you rewrote a page and these are its old strings, this is expected.',
  '  If you do not recognise a namespace here, you rewrote messages from a',
  '  stale copy and are about to revert another session. Re-read the file',
  '  from disk, reapply your change, and commit again.',
  '',
  '  Once you have read the list:',
  '',
  '      ALLOW_MESSAGE_KEY_DELETION=1 git commit ...',
  '',
]

process.stderr.write(lines.join('\n') + '\n')
process.exit(1)
