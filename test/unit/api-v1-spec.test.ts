/**
 * Holds the endpoint specs in `src/lib/api-v1/spec/` (the source of
 * `public/openapi.json`) to the routes they describe.
 *
 * `generate-openapi.mjs --check` proves the JSON matches the specs; this proves
 * the specs match the code. Each route method on disk has exactly one spec, the
 * spec asks for the scope the handler demands, every literal error code the
 * handler can answer with is listed, and every listed code is one
 * `/docs/api/errors` documents.
 */
import fs from 'fs'
import path from 'path'
import type { EndpointSpec } from '@/lib/api-v1/spec/types'
import { DOCUMENTED_ERROR_CODES, DOCUMENTED_REJECTION_REASONS } from '@/lib/api-v1/documented-codes'

const ROOT = path.resolve(__dirname, '../..')
const SPEC_DIR = path.join(ROOT, 'src/lib/api-v1/spec')
const V1_DIR = path.join(ROOT, 'src/app/api/v1')
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const
/** One post's edit, shared by `PATCH /posts/{postId}` and `PATCH /posts`. */
const PATCH_POST = fs.readFileSync(path.join(ROOT, 'src/lib/api-v1/patch-post.ts'), 'utf8')
/** One post's media set, shared by `PUT /posts/{postId}/media` and `PUT /posts/media`. */
const POST_MEDIA = fs.readFileSync(path.join(ROOT, 'src/lib/api-v1/post-media.ts'), 'utf8')

function loadSpecs(): { endpoints: Array<[string, EndpointSpec]>; schemas: Record<string, unknown> } {
  const endpoints: Array<[string, EndpointSpec]> = []
  let schemas: Record<string, unknown> = {}
  for (const file of fs.readdirSync(SPEC_DIR).filter((f) => f.endsWith('.ts') && f !== 'types.ts')) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(path.join(SPEC_DIR, file)) as Record<string, unknown>
    for (const [name, value] of Object.entries(mod)) {
      if (name === 'schemas') schemas = { ...schemas, ...(value as Record<string, unknown>) }
      else if (value && typeof value === 'object' && 'method' in value && 'path' in value) {
        endpoints.push([name, value as EndpointSpec])
      }
    }
  }
  return { endpoints, schemas }
}

/** `/posts/{postId}` → `src/app/api/v1/posts/[postId]/route.ts`. */
function routeFileOf(specPath: string): string {
  return path.join(V1_DIR, specPath.replace(/\{(\w+)\}/g, '[$1]'), 'route.ts')
}

/**
 * The source of one exported handler, up to the next export or handler.
 *
 * Every method is exported as `export const GET = withApiRequestAnalytics(…,
 * handleGet)` (`api-request-analytics.test.ts`), so follow that to the
 * function it wraps.
 */
function handlerSource(file: string, method: string): string | null {
  const src = fs.readFileSync(file, 'utf8')
  const wrapped = new RegExp(`export\\s+const\\s+${method}\\s*=\\s*withApiRequestAnalytics\\([^,]+,\\s*(\\w+)\\)`).exec(src)
  if (!wrapped) return null
  const start = src.search(new RegExp(`async\\s+function\\s+${wrapped[1]}\\b`))
  if (start < 0) return null
  const rest = src.slice(start + 1)
  const next = rest.search(/\n(export\s|async\s+function\s+handle)/)
  return next < 0 ? src.slice(start) : src.slice(start, start + 1 + next)
}

function v1Routes(): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) walk(full)
      else if (e.name === 'route.ts') {
        const urlPath = '/' + path.relative(V1_DIR, dir).split(path.sep).join('/').replace(/\[(\w+)\]/g, '{$1}')
        for (const method of METHODS) if (handlerSource(full, method)) out.push(`${method} ${urlPath}`)
      }
    }
  }
  walk(V1_DIR)
  return out
}

const matches = (source: string, pattern: RegExp) => [...source.matchAll(pattern)].map((m) => m[1])

const { endpoints, schemas } = loadSpecs()
const DOCUMENTED = new Set<string>([...DOCUMENTED_ERROR_CODES, ...DOCUMENTED_REJECTION_REASONS])

describe('API v1 endpoint specs', () => {
  it('loads the specs at all', () => {
    expect(endpoints.length).toBeGreaterThanOrEqual(5)
    expect(Object.keys(schemas)).toContain('Error')
  })

  it('has exactly one spec per route method on disk, and none without a route', () => {
    const specKeys = endpoints.map(([, e]) => `${e.method} ${e.path}`)
    expect(new Set(specKeys).size).toBe(specKeys.length)
    expect([...specKeys].sort()).toEqual(v1Routes().sort())
  })

  it('asks for the scope the handler demands', () => {
    const problems: string[] = []
    for (const [name, e] of endpoints) {
      const src = handlerSource(routeFileOf(e.path), e.method) ?? ''
      const demanded = /authenticateApiV1\(\s*request,\s*\{\s*scope:\s*'(\w+)'/.exec(src)?.[1]
      if (demanded && demanded !== e.scope) problems.push(`${name}: handler demands ${demanded}, spec says ${e.scope}`)
      // A handler that checks the scope itself (it depends on the body) must say so.
      if (!demanded && e.scope && !e.scopeNote) problems.push(`${name}: scope checked in the body needs a scopeNote`)
    }
    expect(problems).toEqual([])
  })

  it('lists every literal error code the handler answers with', () => {
    const problems: string[] = []
    for (const [name, e] of endpoints) {
      const src = handlerSource(routeFileOf(e.path), e.method) ?? ''
      const emitted = new Set([
        ...matches(src, /apiError\(\s*\d+,\s*'[a-z_]+',\s*'([a-z_]+)'/g),
        ...matches(src, /code: '([a-z_]+)'/g),
      ])
      // An edit is made by `planPatch`, for one post and for each entry of a
      // batch: its refusals are the handler's, so they are read from there.
      if (/planPatch\(|patchBodyProblem\(/.test(src)) {
        for (const code of [
          ...matches(PATCH_POST, /refuse\(\s*\d+,\s*'[a-z_]+',\s*'([a-z_]+)'/g),
          ...matches(PATCH_POST, /bad\(\s*'([a-z_]+)'/g),
        ]) {
          emitted.add(code)
        }
      }
      // The same for a media set: `setOnePostMedia`, alone or for each entry
      // of the batch (`setPostsMedia`), where a refusal is the request's
      // error when no post went through.
      if (/setOnePostMedia\(|setPostsMedia\(/.test(src)) {
        for (const code of matches(POST_MEDIA, /refuse\(\s*\d+,\s*'[a-z_]+',\s*'([a-z_]+)'/g)) emitted.add(code)
      }
      if (/withIdempotency\(|beginIdempotent\(/.test(src)) {
        emitted.add('idempotency_in_flight')
        emitted.add('idempotency_key_reused')
        if (!e.idempotent) problems.push(`${name}: honours Idempotency-Key but the spec does not say so`)
      }
      // A workspace named in the path is the resource, so it can only be not found.
      if (/resolveWorkspace\(/.test(src) && !e.path.includes('{workspaceId}')) {
        emitted.add('workspace_required')
        emitted.add('workspace_not_found')
      }
      // Shared answers the generator adds to every operation.
      emitted.delete('internal_error')
      if (e.scope) emitted.delete('insufficient_scope')
      for (const code of emitted) if (!e.codes.includes(code)) problems.push(`${name}: emits ${code}, not in its spec`)
    }
    expect(problems).toEqual([])
  })

  it('lists only codes /docs/api/errors documents', () => {
    const undocumented = endpoints.flatMap(([name, e]) =>
      e.codes.filter((c) => !DOCUMENTED.has(c)).map((c) => `${name}: ${c}`),
    )
    expect(undocumented).toEqual([])
  })

  it('references only schemas that exist, and links a docs page that exists', () => {
    const refs = new Set<string>()
    const collect = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(collect)
      else if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) {
          if (k === '$ref' && typeof x === 'string') refs.add(x)
          else collect(x)
        }
      }
    }
    collect(endpoints.map(([, e]) => e))
    collect(schemas)
    expect([...refs].filter((r) => !(r in schemas))).toEqual([])

    const docsRoot = path.join(ROOT, 'src/app/[locale]/(public)')
    const missingDocs = endpoints
      .filter(([, e]) => !fs.existsSync(path.join(docsRoot, e.docs, 'page.tsx')))
      .map(([name, e]) => `${name}: ${e.docs}`)
    expect(missingDocs).toEqual([])
  })
})
