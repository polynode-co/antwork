/**
 * `/docs/api` must describe the API that is deployed, not the one that was
 * planned. The page's numbers are imported from the constants the server
 * enforces; the error codes and rejection reasons cannot be, because they are
 * string literals spread across the route and its helpers. So this reads those
 * sources and compares them with the documented lists, both ways:
 *
 * - a code the API can return that the page does not list is a caller
 *   branching on something they were never told exists;
 * - a code the page lists that nothing returns is a promise the API broke.
 */

import fs from 'fs'
import path from 'path'
import {
  DEPRECATED_REJECTION_REASONS,
  DOCUMENTED_ERROR_CODES,
  DOCUMENTED_REJECTION_REASONS,
} from '@/lib/api-v1/documented-codes'
import { ENGINE_TO_PUBLIC } from '@/lib/api-v1/refusal-codes'

const ROOT = path.resolve(__dirname, '../..')

function sources(...dirs: string[]): string {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith('.ts')) out.push(fs.readFileSync(full, 'utf8'))
    }
  }
  for (const dir of dirs) walk(path.join(ROOT, dir))
  return out.join('\n')
}

function matches(source: string, pattern: RegExp): string[] {
  return [...source.matchAll(pattern)].map(m => m[1])
}

const API_SOURCE = [
  sources('src/app/api/v1', 'src/lib/api-v1'),
  // The engine behind `GET /api/v1/posts`; its refusals reach the caller as codes.
  fs.readFileSync(path.join(ROOT, 'src/lib/posts/list-posts.ts'), 'utf8'),
  // The identity rules behind POST and PATCH /api/v1/workspaces.
  fs.readFileSync(path.join(ROOT, 'src/lib/workspaces/update-workspace.ts'), 'utf8'),
].join('\n')
const CREATE_POSTS = fs.readFileSync(path.join(ROOT, 'src/lib/posts/create-posts.ts'), 'utf8')
const VERIFY = fs.readFileSync(path.join(ROOT, 'src/lib/api-keys/verify.ts'), 'utf8')

/**
 * `createPosts` can return this, but not to the API: `not_bound` means "no
 * bound account", and the route asks `createPosts` to refuse every unbound
 * account first (`requireResolvedAccount`).
 */
const UNREACHABLE_FROM_API = new Set(['not_bound'])

/**
 * `editWorkspace` can refuse an edit with no fields as `no_fields`, but the
 * v1 PATCH answers that as `invalid_body` (it names the fields it takes).
 */
const CODES_NOT_FROM_API = new Set(['no_fields'])

function emittedRejectionReasons(): Set<string> {
  const union = CREATE_POSTS.match(/export type RejectionReason =([\s\S]*?);/)
  if (!union) throw new Error('RejectionReason union not found in create-posts.ts')
  const fromUnion = matches(union[1], /'([a-z_]+)'/g)
  // Reasons the route assigns itself, before `createPosts` runs.
  const fromRoute = [
    ...matches(API_SOURCE, /reason: '([a-z_]+)' as const/g),
    ...matches(API_SOURCE, /rejectedRow\([^)]*?'([a-z_]+)',\s*`/g),
  ]
  // The draft builder's and the guards' refusals, as `refusal-codes.ts` names them.
  const fromEngine = Object.values(ENGINE_TO_PUBLIC)
  return new Set([...fromUnion, ...fromRoute, ...fromEngine].filter(r => !UNREACHABLE_FROM_API.has(r)))
}

function emittedErrorCodes(reasons: Set<string>): Set<string> {
  const codes = [
    // apiError(status, 'type', 'code', ...)
    ...matches(API_SOURCE, /apiError\(\s*\d+,\s*'[a-z_]+',\s*'([a-z_]+)'/g),
    // The same envelope as plain data, for an answer a batch puts on a post's
    // row: refuse(status, 'type', 'code', ...) in `patch-post.ts`.
    ...matches(API_SOURCE, /refuse\(\s*\d+,\s*'[a-z_]+',\s*'([a-z_]+)'/g),
    // The `posts[]` parser's refusals: fail('code', ...)
    ...matches(API_SOURCE, /fail\(\s*'([a-z_]+)'/g),
    // Literal codes in hand-built bodies, helper results and ternaries.
    ...matches(API_SOURCE, /code: '([a-z_]+)'/g),
    // The 429's code; `rate_limit_error` is its type, not a code.
    ...matches(API_SOURCE, /'(rate_limit_(?!error)[a-z]+)'/g),
    // The fallback when a refused create carries no per-target reason.
    ...matches(API_SOURCE, /reason \?\? '([a-z_]+)'/g),
    // `api_key_${verification.reason}`
    ...matches(VERIFY, /reason: '([a-z]+)'/g).map(r => `api_key_${r}`),
  ]
  // A create where nothing was accepted answers with the first target's
  // rejection reason as its `code`; those are documented in the reasons table.
  return new Set(codes.filter(c => !reasons.has(c) && !CODES_NOT_FROM_API.has(c)))
}

describe('/docs/api stays in sync with the deployed API', () => {
  const reasons = emittedRejectionReasons()
  const codes = emittedErrorCodes(reasons)

  it('the extraction found the codes it should, so an empty match cannot pass', () => {
    expect(codes.has('post_not_found')).toBe(true)
    expect(codes.has('api_key_revoked')).toBe(true)
    expect(codes.has('rate_limit_daily')).toBe(true)
    expect(codes.has('workspace_required')).toBe(true)
    expect(reasons.has('unknown_pinterest_board')).toBe(true)
    expect(codes.has('media_not_in_library')).toBe(true)
    expect(codes.has('invalid_hashtags')).toBe(true)
  })

  it('documents every error code the API returns, and none it does not', () => {
    expect([...DOCUMENTED_ERROR_CODES].sort()).toEqual([...codes].sort())
  })

  it('documents every rejection reason the API returns, and none it does not, bar the deprecated', () => {
    const live = DOCUMENTED_REJECTION_REASONS.filter(r => !DEPRECATED_REJECTION_REASONS.includes(r))
    expect([...live].sort()).toEqual([...reasons].sort())
  })

  it('no longer returns a deprecated reason', () => {
    for (const reason of DEPRECATED_REJECTION_REASONS) expect(reasons.has(reason)).toBe(false)
  })

  it.each(['en', 'es'])('has %s copy for every documented code and reason', locale => {
    const messages = JSON.parse(
      fs.readFileSync(path.join(ROOT, `src/messages/${locale}.json`), 'utf8'),
    ).docsApi.errors
    for (const code of DOCUMENTED_ERROR_CODES) expect(messages.codes[code]).toEqual(expect.any(String))
    for (const reason of DOCUMENTED_REJECTION_REASONS) {
      expect(messages.reasons[reason]).toEqual(expect.any(String))
    }
  })
})
