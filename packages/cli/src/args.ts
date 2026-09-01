import { readFileSync } from 'node:fs'

/**
 * The command line was wrong, as opposed to the request being refused.
 *
 * Exists so `main` can exit 2 for it. The docs promise `2` for "you used it
 * wrong" and `1` for "the operation failed", and without a distinct type every
 * one of these landed in the generic catch and exited 1 — so a typo in a flag
 * was indistinguishable from a quota refusal to anything reading `$?`.
 */
export class UsageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UsageError'
  }
}

/**
 * Parse `key=value` pairs for the raw-tool escape hatch.
 *
 * Values are typed by shape rather than by schema, because `tools/list` gives us
 * JSON Schema but no per-argument descriptions, and guessing from the schema at
 * parse time would mean a network round trip before we can read the command
 * line. The rules, in order:
 *
 *   key=@file.json   read and parse that file    (dict / list-of-dict arguments)
 *   key=true|false   boolean
 *   key=null         null
 *   key=123          number, only if it round-trips exactly
 *   key=[...] {...}  parsed as JSON
 *   key=anything     string
 *
 * A leading `\` escapes the whole value into a string, so `key=\@literal` and
 * `key=\true` are the way to pass those as text.
 */
export function parseToolArgs(pairs: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}

  for (const pair of pairs) {
    const eq = pair.indexOf('=')
    if (eq <= 0) {
      throw new UsageError(`Expected key=value, got "${pair}"`)
    }
    const key = pair.slice(0, eq)
    const raw = pair.slice(eq + 1)
    out[key] = coerce(raw)
  }

  return out
}

function coerce(raw: string): unknown {
  if (raw.startsWith('\\')) return raw.slice(1)

  if (raw.startsWith('@')) {
    const path = raw.slice(1)
    const text = readFileSync(path, 'utf8')
    try {
      return JSON.parse(text)
    } catch (error) {
      throw new Error(`${path} is not valid JSON: ${(error as Error).message}`)
    }
  }

  if (raw === 'true') return true
  if (raw === 'false') return false
  if (raw === 'null') return null

  // Only treat it as a number when the round trip is lossless. Otherwise an id
  // like "0123" or a 20-digit snowflake silently changes value.
  if (/^-?\d+(\.\d+)?$/.test(raw)) {
    const n = Number(raw)
    if (String(n) === raw) return n
  }

  const first = raw[0]
  if (first === '[' || first === '{') {
    try {
      return JSON.parse(raw)
    } catch {
      // Fall through to string: a caption that opens with a brace is far more
      // likely than a malformed JSON literal.
    }
  }

  return raw
}
