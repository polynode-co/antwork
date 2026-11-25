#!/usr/bin/env node
/**
 * Build `public/openapi.json` from the endpoint specs in `src/lib/api-v1/spec/`.
 *
 * One source per endpoint, plain TS objects, and this turns them into an
 * OpenAPI 3.1 document served at https://antwork.io/openapi.json. The specs are
 * the source; the JSON is committed so a deploy never has to build it, and
 * `--check` fails the gate when someone edits a spec and forgets to run this.
 *
 * Usage:
 *   node scripts/generate-openapi.mjs           # write public/openapi.json
 *   node scripts/generate-openapi.mjs --check   # exit 1 if it is stale
 *
 * Zero dependencies, like generate-platform-rules.mjs: it runs before `npm ci`
 * in the Cloud Build `verify` step. The specs are `.ts`, imported with Node's
 * built-in type stripping (Node 22.18+ / 24), which is why a spec may not
 * import a value from another file (see `src/lib/api-v1/spec/types.ts`).
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// Node warns that a `.ts` file under a package with no `"type"` was reparsed as
// ESM. True, expected, and noise in a gate log; every other warning still prints.
process.removeAllListeners('warning')
process.on('warning', (w) => {
  if (w.code !== 'MODULE_TYPELESS_PACKAGE_JSON') console.warn(w)
})

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const SPEC_DIR = join(repoRoot, 'src/lib/api-v1/spec')
const OUT = join(repoRoot, 'public/openapi.json')
// Zero dependencies too, so it can run here before `npm ci`.
const CONNECTOR_BUILD = join(repoRoot, 'integrations/power-platform/build.mjs')

/** Answers every endpoint can give, whatever it does. */
const SHARED = {
  401: { description: 'No usable API key.', codes: ['api_key_missing', 'api_key_malformed', 'api_key_unknown', 'api_key_revoked'] },
  403: { description: 'The key cannot do this.', codes: ['subscription_inactive'] },
  429: { description: 'Rate limited. See the X-RateLimit-* and Retry-After headers.', codes: ['rate_limit_burst', 'rate_limit_daily'] },
  500: { description: 'Something went wrong on our end.', codes: ['internal_error'] },
}

/** Which status an endpoint-specific code answers with. Anything unlisted is a 400. */
const STATUS_OF = {
  insufficient_scope: 403,
  post_not_found: 404,
  idempotency_in_flight: 409,
  idempotency_key_reused: 422,
}
/** Codes that answer 404 on the endpoints whose path names the resource. */
const NOT_FOUND = /_not_found$/

const ref = (name) => ({ $ref: `#/components/schemas/${name}` })

/** `{ $ref: 'Post' }` → `{ $ref: '#/components/schemas/Post' }`, anywhere in a schema. */
function resolveRefs(value) {
  if (Array.isArray(value)) return value.map(resolveRefs)
  if (!value || typeof value !== 'object') return value
  const out = {}
  for (const [k, v] of Object.entries(value)) {
    out[k] = k === '$ref' && typeof v === 'string' && !v.startsWith('#') ? `#/components/schemas/${v}` : resolveRefs(v)
  }
  return out
}

function statusFor(code, endpoint) {
  if (endpoint.statuses?.[code]) return endpoint.statuses[code]
  if (STATUS_OF[code]) return STATUS_OF[code]
  // A resource named in the path that is not the caller's is a 404; the same
  // code read from a body or a query is a 400 about that field.
  if (NOT_FOUND.test(code) && endpoint.path.includes('{')) {
    const resource = code.replace(NOT_FOUND, '')
    if (endpoint.path.toLowerCase().includes(`/${resource}`)) return 404
  }
  return 400
}

function errorResponse(description, codes) {
  return {
    description: `${description} Codes: ${codes.map((c) => `\`${c}\``).join(', ')}.`,
    'x-error-codes': codes,
    content: { 'application/json': { schema: ref('Error') } },
  }
}

function operation(name, endpoint) {
  const responses = {}
  for (const [status, r] of Object.entries(endpoint.responses)) {
    responses[status] = {
      description: r.description,
      ...(r.schema ? { content: { 'application/json': { schema: resolveRefs(r.schema) } } } : {}),
    }
  }

  const byStatus = new Map()
  const add = (status, code) => byStatus.set(status, [...(byStatus.get(status) ?? []), code])
  for (const code of endpoint.codes) add(statusFor(code, endpoint), code)
  if (endpoint.scope) add(403, 'insufficient_scope')
  for (const [status, shared] of Object.entries(SHARED)) for (const code of shared.codes) add(Number(status), code)

  const describe = { 400: 'The request was refused.', 404: 'Not found on this account.', 409: 'Conflict.', 422: 'Unprocessable.' }
  for (const [status, codes] of [...byStatus.entries()].sort(([a], [b]) => a - b)) {
    responses[status] = errorResponse(SHARED[status]?.description ?? describe[status] ?? 'Refused.', [...new Set(codes)])
  }

  const parameters = (endpoint.params ?? []).map((p) => ({
    name: p.name,
    in: p.in,
    required: p.in === 'path' ? true : Boolean(p.required),
    description: p.description,
    schema: p.schema,
  }))
  if (endpoint.idempotent) {
    parameters.push({
      name: 'Idempotency-Key',
      in: 'header',
      required: false,
      description: 'A retry with the same key and body replays the first answer instead of acting twice. See /docs/api/idempotency.',
      schema: { type: 'string' },
    })
  }

  const scopeLine = endpoint.scope
    ? `Scope: \`${endpoint.scope}\`.${endpoint.scopeNote ? ` ${endpoint.scopeNote}` : ''}`
    : 'Any valid key.'
  return {
    operationId: name,
    summary: endpoint.summary,
    description: [endpoint.description, scopeLine, `Docs: https://antwork.io${endpoint.docs}`].filter(Boolean).join('\n\n'),
    'x-antwork-scope': endpoint.scope,
    externalDocs: { url: `https://antwork.io${endpoint.docs}` },
    ...(parameters.length ? { parameters } : {}),
    ...(endpoint.body
      ? {
          requestBody: {
            required: endpoint.body.required,
            content: { 'application/json': { schema: resolveRefs(endpoint.body.schema) } },
          },
        }
      : {}),
    responses,
  }
}

async function loadSpecs() {
  const files = readdirSync(SPEC_DIR)
    .filter((f) => f.endsWith('.ts') && f !== 'types.ts')
    .sort()
  const endpoints = []
  let schemas = {}
  for (const file of files) {
    const mod = await import(pathToFileURL(join(SPEC_DIR, file)).href)
    for (const [name, value] of Object.entries(mod)) {
      if (name === 'schemas') schemas = { ...schemas, ...value }
      else if (value && typeof value === 'object' && 'method' in value && 'path' in value) endpoints.push([name, value])
    }
  }
  return { endpoints, schemas }
}

async function buildOpenApi() {
  const { endpoints, schemas } = await loadSpecs()
  const paths = {}
  const seen = new Set()
  for (const [name, endpoint] of endpoints.sort(([, a], [, b]) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method))) {
    const key = `${endpoint.method} ${endpoint.path}`
    if (seen.has(key)) throw new Error(`Two specs for ${key}`)
    seen.add(key)
    paths[endpoint.path] ??= {}
    paths[endpoint.path][endpoint.method.toLowerCase()] = operation(name, endpoint)
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Antwork API',
      version: 'v1',
      description:
        'Draft, schedule and publish social posts on the accounts connected to your Antwork workspaces. Reference: https://antwork.io/docs/api',
    },
    servers: [{ url: 'https://antwork.io/api/v1' }],
    security: [{ apiKey: [] }],
    paths,
    components: {
      securitySchemes: {
        apiKey: { type: 'http', scheme: 'bearer', description: '`Authorization: Bearer ak_...`. See /docs/api/keys.' },
      },
      schemas: Object.fromEntries(Object.entries(schemas).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, resolveRefs(v)])),
    },
  }
}

{
  const contents = JSON.stringify(await buildOpenApi(), null, 2) + '\n'
  const check = process.argv.includes('--check')
  let actual = null
  try {
    actual = readFileSync(OUT, 'utf8')
  } catch {
    // Missing is stale.
  }
  if (actual !== contents) {
    if (check) {
      console.error(
        'public/openapi.json is stale: an endpoint spec in src/lib/api-v1/spec/ changed without regenerating it.\n' +
          'Fix: npm run openapi && git add public/openapi.json integrations/power-platform',
      )
      process.exit(1)
    }
    writeFileSync(OUT, contents)
    console.log('wrote public/openapi.json')
  } else if (!check) {
    console.log('public/openapi.json already up to date')
  }

  // The Power Platform connector is built from public/openapi.json, so it is
  // rebuilt (or, with --check, checked) here too. Two API changes once landed
  // without it, and only a unit test noticed (#3376).
  try {
    execFileSync(process.execPath, [CONNECTOR_BUILD, ...(check ? ['--check'] : [])], { stdio: 'inherit' })
  } catch {
    if (check) console.error('Fix: npm run openapi && git add integrations/power-platform')
    process.exit(1)
  }
}
