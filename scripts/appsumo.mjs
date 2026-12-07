#!/usr/bin/env node
/**
 * AppSumo codes (#2878), from an admin's machine: make the codes file AppSumo
 * sells, and apply AppSumo's list of refunded (deleted) codes.
 *
 * Usage:
 *   npm run appsumo:codes -- --count 1000 [--batch jan-launch] [--out ~/appsumo-codes.csv]
 *   npm run appsumo:refunds -- ~/Downloads/deleted-codes.csv [--dry-run]
 *
 * codes    Asks the app for `--count` new codes (1 to 10,000, in requests of
 *          1,000) and writes them to a CSV, one code per line, no header:
 *          the file to upload to AppSumo. The app stores only each code's
 *          hash, so this file is the one copy: keep it private. It is
 *          written outside the repository (default `~/antwork-appsumo-codes-<batch>.csv`),
 *          and the script refuses a path inside it, so codes are never
 *          committed. It never overwrites a file. Each part is written as
 *          soon as it arrives, so a run that stops halfway keeps what it made.
 * refunds  Reads every code in a file (any CSV or text: whatever matches
 *          `AW-XXXX-XXXX-XXXX-XXXX` is a code) and takes those codes back:
 *          a redeemed one drops its account one tier, or to Free from the
 *          last, keeping the account's data; an unused one can no longer be
 *          redeemed. Safe to run again on the same file.
 *
 * Environment (read from `.env.local` or `.env` when not already set):
 *   ANTWORK_URL        the app to call; defaults to NEXT_PUBLIC_APP_URL, then
 *                      http://localhost:3000. For prd: https://antwork.io
 *   ADMIN_API_TOKEN    that deployment's admin token
 *
 * Zero dependencies beyond Node.
 */
import { appendFileSync, existsSync, openSync, closeSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export const CODES_PER_REQUEST = 1000
export const REFUNDS_PER_REQUEST = 500
export const MAX_CODES = 10_000

const CODE = /\bAW[-\s]?[0-9A-Z]{4}[-\s]?[0-9A-Z]{4}[-\s]?[0-9A-Z]{4}[-\s]?[0-9A-Z]{4}\b/gi

/** Every code in a text (a CSV from AppSumo, or a plain list), once each, in order. */
export function extractCodes(text) {
  const seen = new Set()
  const out = []
  for (const match of String(text).matchAll(CODE)) {
    const code = match[0].toUpperCase().replace(/[^0-9A-Z]/g, '')
    const written = `AW-${code.slice(2).match(/.{4}/g).join('-')}`
    if (!seen.has(written)) {
      seen.add(written)
      out.push(written)
    }
  }
  return out
}

/** Whether `path` is the repository or inside it, symlinks resolved as far as they exist. */
export function insideRepo(path, root = repoRoot) {
  const real = (p) => {
    try {
      return realpathSync(p)
    } catch {
      return existsSync(dirname(p)) ? join(realpathSync(dirname(p)), p.split(sep).pop()) : resolve(p)
    }
  }
  const target = real(resolve(path))
  const base = real(root)
  return target === base || target.startsWith(base + sep)
}

/** A safe batch label: letters, digits, `-` and `_`, at most 40. */
export function batchLabel(raw, now = new Date()) {
  const label = typeof raw === 'string' ? raw.trim().replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 40) : ''
  return label || `batch-${now.toISOString().slice(0, 10)}`
}

function args(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const [key, inline] = a.slice(2).split('=', 2)
      if (inline !== undefined) out[key] = inline
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) out[key] = argv[++i]
      else out[key] = true
    } else out._.push(a)
  }
  return out
}

function loadEnv() {
  for (const file of ['.env.local', '.env']) {
    const path = join(repoRoot, file)
    if (!existsSync(path)) continue
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
    }
  }
}

async function call(path, body) {
  const base = (process.env.ANTWORK_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '')
  const token = process.env.ADMIN_API_TOKEN
  if (!token) throw new Error('ADMIN_API_TOKEN is not set')
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`${path} answered ${res.status}: ${json?.error ?? 'no body'}`)
  return json
}

async function makeCodes(opts) {
  const count = Number(opts.count)
  if (!Number.isInteger(count) || count < 1 || count > MAX_CODES) throw new Error(`--count must be 1 to ${MAX_CODES}`)
  const batch = batchLabel(opts.batch)
  const out = resolve(String(opts.out ?? join(homedir(), `antwork-appsumo-codes-${batch}.csv`)).replace(/^~(?=$|\/)/, homedir()))
  if (insideRepo(out)) throw new Error(`Refusing to write codes inside the repository (${out}): they must never be committed.`)
  // `wx`: never overwrite a file of codes already handed out.
  closeSync(openSync(out, 'wx', 0o600))
  let made = 0
  while (made < count) {
    const n = Math.min(CODES_PER_REQUEST, count - made)
    const { codes } = await call('/api/admin/appsumo/codes', { count: n, batch })
    appendFileSync(out, codes.map((c) => `${c}\n`).join(''))
    made += codes.length
    console.log(`  ${made} of ${count}`)
  }
  console.log(`Wrote ${made} codes (batch ${batch}) to ${out}`)
}

async function applyRefunds(opts) {
  const file = opts._[1]
  if (!file) throw new Error('Give the file of refunded codes: npm run appsumo:refunds -- <file>')
  const codes = extractCodes(readFileSync(resolve(file.replace(/^~(?=$|\/)/, homedir())), 'utf8'))
  console.log(`${codes.length} codes in ${file}`)
  if (opts['dry-run'] || codes.length === 0) return
  const summary = {}
  for (let i = 0; i < codes.length; i += REFUNDS_PER_REQUEST) {
    const { results } = await call('/api/admin/appsumo/refunds', { codes: codes.slice(i, i + REFUNDS_PER_REQUEST) })
    for (const r of results) {
      summary[r.outcome] = (summary[r.outcome] ?? 0) + 1
      if (r.outcome === 'refunded') console.log(`  ${r.code}  ${r.userId}  now ${r.plan}`)
    }
  }
  for (const [outcome, n] of Object.entries(summary)) console.log(`${outcome.padEnd(17)} ${n}`)
}

async function main() {
  loadEnv()
  const opts = args(process.argv.slice(2))
  const command = opts._[0]
  if (command === 'codes') return makeCodes(opts)
  if (command === 'refunds') return applyRefunds(opts)
  throw new Error('Usage: node scripts/appsumo.mjs codes --count <n> [--batch <name>] [--out <file>] | refunds <file> [--dry-run]')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((err) => {
    console.error(err.message)
    process.exit(1)
  })
}
