/**
 * Rule 1 of AGENTS.md, against exact values: figures, identifiers and
 * sentences that were taken out of the repository must not come back.
 *
 * The values themselves are private, so they are not in this file. Set
 * ANTWORK_PRIVATE_VALUES to the path of a text file that holds them, one per
 * line (`#` starts a comment, `re:` starts a case-insensitive regular
 * expression). Without it the check is skipped. Matching ignores case, comment
 * markers and line breaks, so a value wrapped across two comment lines is
 * still found.
 */
import { execFileSync } from 'child_process'
import fs from 'fs'
import path from 'path'

const ROOT = process.cwd()
const VALUES_FILE = process.env.ANTWORK_PRIVATE_VALUES
const BINARY = /\.(png|jpe?g|webp|gif|avif|ico|woff2?|ttf|otf|pdf|mp4|zip)$/i

/** Lower case, comment markers and line breaks folded into single spaces. */
function normalise(text: string): string {
  return text
    .replace(/\r/g, '')
    .replace(/\n\s*(?:\/\/+|\*+\/?|#+|\/\*+)?\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

function loadValues(file: string): { literal: string[]; patterns: RegExp[] } {
  const literal: string[] = []
  const patterns: RegExp[] = []
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('re:')) patterns.push(new RegExp(line.slice(3), 'i'))
    else literal.push(normalise(line))
  }
  return { literal, patterns }
}

function trackedTextFiles(): string[] {
  return execFileSync('git', ['ls-files'], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 })
    .toString()
    .split('\n')
    .filter((f) => f && !BINARY.test(f) && fs.existsSync(path.join(ROOT, f)))
}

const run = VALUES_FILE && fs.existsSync(VALUES_FILE) ? describe : describe.skip

run('no removed private value in the public tree', () => {
  it('finds none of the listed values in any tracked file', () => {
    const { literal, patterns } = loadValues(VALUES_FILE as string)
    expect(literal.length + patterns.length).toBeGreaterThan(0)
    const found: string[] = []
    for (const f of trackedTextFiles()) {
      const text = fs.readFileSync(path.join(ROOT, f), 'utf8')
      const flat = normalise(text)
      literal.forEach((v, i) => {
        if (flat.includes(v)) found.push(`${f} (value ${i + 1})`)
      })
      patterns.forEach((re, i) => {
        if (re.test(text) || re.test(flat)) found.push(`${f} (pattern ${i + 1})`)
      })
    }
    // Only file names and value numbers are printed, never the values.
    expect(found).toEqual([])
  })
})
