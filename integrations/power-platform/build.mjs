#!/usr/bin/env node
/**
 * Build the Power Platform connector definition (`apiDefinition.swagger.json`)
 * from `public/openapi.json`.
 *
 * Microsoft certifies connectors as Swagger 2.0 with its own extensions
 * (x-ms-summary, x-ms-visibility, x-ms-dynamic-values). The response schemas
 * come from the public spec, converted here, so the connector cannot drift
 * from the API; the operations, their wording and the request bodies are
 * written below, because Microsoft's certification rules (summaries of 80
 * characters, full-sentence descriptions, no product names) differ from ours.
 *
 * Usage:
 *   node integrations/power-platform/build.mjs           # write it
 *   node integrations/power-platform/build.mjs --check   # exit 1 if stale
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = dirname(fileURLToPath(import.meta.url))
const SPEC = JSON.parse(readFileSync(join(DIR, '../../public/openapi.json'), 'utf8'))
const OUT = join(DIR, 'apiDefinition.swagger.json')
const SCHEMAS = SPEC.components.schemas

/** Response fields a flow has no use for: the type tag, and TikTok's consent UI, which only the Antwork app shows. */
const OMIT = new Set(['object', 'tiktokChoices', 'tagChecks', 'problems'])

const definitions = {}

/** Field names whose generated label reads badly. */
const LABELS = { durationSec: 'Duration in seconds', param: 'Parameter', at: 'Time', similarRecent: 'Similar recent posts' }

/** "publishedUrl" -> "Published URL" */
function label(name) {
  if (LABELS[name]) return LABELS[name]
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(' ')
    .map(w => (/^(url|urls|id|ids)$/i.test(w) ? w.toUpperCase().replace(/S$/, 's') : w.toLowerCase()))
  const text = words.join(' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Plain ASCII without Markdown: Microsoft's validator and its translators read these strings. */
function plain(text) {
  return text
    .replace(/`/g, '')
    .replace(/\u2026/g, '...')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2265/g, '>=')
    .replace(/[\u2013\u2014]/g, '-')
}

/** OpenAPI 3.1 schema -> Swagger 2.0 schema, registering referenced schemas as definitions. */
function convert(schema) {
  if (!schema || typeof schema !== 'object') return {}
  if (schema.$ref) {
    const name = schema.$ref.split('/').pop()
    if (!(name in definitions)) {
      definitions[name] = null // break cycles
      definitions[name] = convert(SCHEMAS[name])
    }
    return { $ref: `#/definitions/${name}` }
  }
  const variants = schema.oneOf ?? schema.anyOf
  if (variants) {
    const real = variants.filter(v => v.type !== 'null')
    const out = convert(real[0])
    if (real.length < variants.length) {
      // A nullable $ref cannot carry x-nullable in Swagger 2.0; inline it.
      const inlined = out.$ref ? { ...definitions[out.$ref.split('/').pop()] } : { ...out }
      // Power Automate's response check reads a null as a string and ignores x-nullable,
      // so a nullable object keeps its properties but drops the explicit type.
      if (inlined.type === 'object') delete inlined.type
      return { ...inlined, ...(schema.description ? { description: plain(schema.description) } : {}), 'x-nullable': true }
    }
    return out
  }
  if (schema.allOf) {
    const merged = { type: 'object', properties: {}, required: [] }
    for (const part of schema.allOf) {
      const c = convert(part)
      const body = c.$ref ? definitions[c.$ref.split('/').pop()] : c
      Object.assign(merged.properties, body.properties ?? {})
      merged.required.push(...(body.required ?? []))
    }
    if (!merged.required.length) delete merged.required
    return merged
  }

  const out = {}
  let type = schema.type
  if (Array.isArray(type)) {
    if (type.includes('null')) out['x-nullable'] = true
    type = type.find(t => t !== 'null')
  }
  if ('const' in schema && !type) type = typeof schema.const
  if (type) out.type = type
  for (const k of ['format', 'description', 'enum', 'default', 'minimum', 'maximum', 'maxItems', 'minItems']) {
    if (k in schema) out[k] = k === 'description' ? plain(schema[k]) : schema[k]
  }
  // Power Automate's response check never recognizes a date-time string and wants every
  // integer sized. These schemas only describe responses; request fields are written below.
  if (out.format === 'date-time') delete out.format
  if (out.type === 'integer' && !out.format) out.format = 'int32'
  if (schema.items) out.items = convert(schema.items)
  if (schema.properties) {
    out.type = 'object'
    out.properties = {}
    for (const [name, prop] of Object.entries(schema.properties)) {
      if (OMIT.has(name)) continue
      if (prop.type === 'null') continue
      const c = convert(prop)
      out.properties[name] = c.$ref ? c : { ...c, 'x-ms-summary': label(name) }
    }
    const required = (schema.required ?? []).filter(r => r in out.properties)
    if (required.length) out.required = required
  }
  if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
    out.additionalProperties = convert(schema.additionalProperties)
  }
  if (out['x-nullable'] && out.type === 'object') delete out.type
  return out
}

/** The 2xx schema of an operation in the public spec. */
function responseOf(path, method, pick) {
  const op = SPEC.paths[path]?.[method]
  if (!op) throw new Error(`${method.toUpperCase()} ${path} is not in public/openapi.json`)
  const [status, res] = Object.entries(op.responses).find(([s]) => s.startsWith('2'))
  const schema = res.content['application/json'].schema
  return { status, description: res.description, schema: convert(pick ? pick(schema) : schema) }
}

// ── Shared parameters ─────────────────────────────────────────────────────

const workspacePicker = {
  'x-ms-dynamic-values': { operationId: 'ListWorkspaces', 'value-collection': 'workspaces', 'value-path': 'id', 'value-title': 'name' },
}
const accountPicker = {
  'x-ms-dynamic-values': { operationId: 'ListAccounts', 'value-collection': 'accounts', 'value-path': 'id', 'value-title': 'name' },
}
const postIdParam = {
  name: 'postId',
  in: 'path',
  required: true,
  type: 'string',
  'x-ms-summary': 'Post ID',
  description: 'The ID of the post, as returned when the draft was created.',
  'x-ms-url-encoding': 'single',
}

// ── Operations ────────────────────────────────────────────────────────────

const OPERATIONS = [
  {
    path: '/workspaces', method: 'get', operationId: 'ListWorkspaces',
    summary: 'List workspaces',
    description: 'Lists every workspace you have in Antwork. Each workspace holds one brand and its social accounts.',
    visibility: 'advanced',
    parameters: [],
  },
  {
    path: '/accounts', method: 'get', operationId: 'ListAccounts',
    summary: 'List social accounts',
    description: 'Lists the social media accounts connected to Antwork, with their platform and connection health.',
    visibility: 'advanced',
    parameters: [
      { name: 'workspaceId', in: 'query', required: false, type: 'string', 'x-ms-summary': 'Workspace', description: 'Only list the accounts in this workspace.', ...workspacePicker },
      { name: 'platform', in: 'query', required: false, type: 'string', 'x-ms-summary': 'Platform', description: 'Only list the accounts on this platform, for example linkedin or instagram.' },
    ],
  },
  {
    path: '/posts', method: 'post', operationId: 'CreateDraftPost',
    summary: 'Create a draft post',
    description: 'Saves a draft post for one social account. A draft is never published until you schedule or publish it.',
    visibility: 'important',
    parameters: [
      {
        name: 'body', in: 'body', required: true,
        'x-ms-summary': 'Post', description: 'The post to create: the account, the text and any media.',
        schema: {
          type: 'object',
          required: ['accounts', 'text', 'draft'],
          properties: {
            workspaceId: { type: 'string', 'x-ms-summary': 'Workspace', description: 'The workspace of the account. Required when you have more than one workspace.', ...workspacePicker },
            accounts: {
              type: 'array', minItems: 1, maxItems: 1,
              'x-ms-summary': 'Account',
              description: 'The social account the post is for. Each draft belongs to one account, so write a separate draft for each account.',
              items: { type: 'string', 'x-ms-summary': 'Account ID', description: 'The ID of the social account.', ...accountPicker },
            },
            text: { type: 'string', 'x-ms-summary': 'Text', description: 'The text of the post. Each platform has its own character limit.' },
            media: {
              type: 'array', 'x-ms-summary': 'Media',
              description: 'Media IDs from the Upload media from URL action, in the order they should appear.',
              items: { type: 'string', 'x-ms-summary': 'Media ID', description: 'The ID of a file in the media library.' },
            },
            scheduledFor: { type: 'string', format: 'date-time', 'x-ms-summary': 'Proposed time', description: 'A proposed publishing time, saved on the draft. The post is not scheduled until you use the Schedule a post action.' },
            draft: { type: 'boolean', default: true, 'x-ms-visibility': 'internal', 'x-ms-summary': 'Draft', description: 'Always true, so the post is saved as a draft.' },
          },
        },
      },
    ],
    response: () => responseOf('/posts', 'post'),
  },
  {
    path: '/media', method: 'post', operationId: 'UploadMediaFromUrl',
    summary: 'Upload media from URL',
    description: 'Adds an image, video or PDF to the media library from a public link, and optionally attaches it to posts.',
    visibility: 'important',
    parameters: [
      {
        name: 'body', in: 'body', required: true,
        'x-ms-summary': 'Media', description: 'The public link to the file, and the posts to attach it to.',
        schema: {
          type: 'object',
          required: ['url'],
          properties: {
            url: { type: 'string', 'x-ms-summary': 'File URL', description: 'A public link to the file itself, not to a page that shows it.' },
            workspaceId: { type: 'string', 'x-ms-summary': 'Workspace', description: 'The workspace to store the file in. Required when you have more than one workspace.', ...workspacePicker },
            attachToPostIds: {
              type: 'array', maxItems: 20, 'x-ms-summary': 'Attach to posts',
              description: 'Posts to add the file to, after any media they already have.',
              items: { type: 'string', 'x-ms-summary': 'Post ID', description: 'The ID of a post that is not published yet.' },
            },
          },
        },
      },
    ],
    // `url` answers MediaCreated; the other variant is the upload form, which this action does not send.
    response: () => responseOf('/media', 'post', s => s.oneOf[0]),
  },
  {
    path: '/posts/{postId}/schedule', method: 'post', operationId: 'SchedulePost',
    summary: 'Schedule a post',
    description: 'Schedules a draft post to publish at a set time, or moves a post that is already scheduled.',
    visibility: 'important',
    parameters: [
      postIdParam,
      {
        name: 'body', in: 'body', required: true,
        'x-ms-summary': 'Schedule', description: 'When to publish the post.',
        schema: {
          type: 'object',
          required: ['scheduledFor'],
          properties: {
            scheduledFor: { type: 'string', 'x-ms-summary': 'Publish at', description: 'When to publish, as an ISO 8601 date and time in the future, at most 30 days ahead. Use next_slot for the next free posting time of the account.' },
          },
        },
      },
    ],
    response: () => responseOf('/posts/{postId}/schedule', 'post'),
  },
  {
    path: '/posts/{postId}/publish', method: 'post', operationId: 'PublishPost',
    summary: 'Publish a post now',
    description: 'Publishes a post to its social account right away. The post becomes public. A failed post is retried.',
    visibility: 'important',
    parameters: [postIdParam],
    response: () => responseOf('/posts/{postId}/publish', 'post'),
  },
  {
    path: '/posts/{postId}', method: 'get', operationId: 'GetPost',
    summary: 'Get a post',
    description: 'Gets one post with its status, its published link and what it still needs before it can publish.',
    visibility: 'advanced',
    parameters: [postIdParam],
    response: () => responseOf('/posts/{postId}', 'get'),
  },
  {
    path: '/posts', method: 'get', operationId: 'ListPosts',
    summary: 'List posts',
    description: 'Lists posts, newest first, filtered by status, workspace or account.',
    visibility: 'advanced',
    parameters: [
      { name: 'status', in: 'query', required: false, type: 'string', enum: ['draft', 'scheduled', 'published', 'failed', 'pending_approval'], 'x-ms-summary': 'Status', description: 'Only list posts in this status.' },
      { name: 'workspaceId', in: 'query', required: false, type: 'string', 'x-ms-summary': 'Workspace', description: 'Only list the posts of this workspace.', ...workspacePicker },
      { name: 'accountId', in: 'query', required: false, type: 'string', 'x-ms-summary': 'Account', description: 'Only list the posts of this account. Requires a status.', ...accountPicker },
      { name: 'limit', in: 'query', required: false, type: 'integer', minimum: 1, maximum: 100, default: 25, 'x-ms-summary': 'Limit', description: 'How many posts to return, from 1 to 100.' },
      { name: 'cursor', in: 'query', required: false, type: 'string', 'x-ms-summary': 'Cursor', description: 'The next cursor value from the previous page.', 'x-ms-visibility': 'advanced' },
    ],
  },
]

// ── Assemble ──────────────────────────────────────────────────────────────

const ERROR_DESCRIPTION = 'Antwork refused the request. The body names the reason in error.code and explains it in error.message.'

function build() {
  const paths = {}
  for (const op of OPERATIONS) {
    const res = op.response ? op.response() : responseOf(op.path, op.method)
    const errorRef = convert({ $ref: '#/components/schemas/Error' })
    paths[op.path] ??= {}
    paths[op.path][op.method] = {
      operationId: op.operationId,
      summary: op.summary,
      description: op.description,
      'x-ms-visibility': op.visibility,
      consumes: op.parameters.some(p => p.in === 'body') ? ['application/json'] : [],
      produces: ['application/json'],
      parameters: op.parameters,
      responses: {
        [res.status]: { description: plain(res.description), schema: res.schema },
        400: { description: ERROR_DESCRIPTION, schema: errorRef },
        401: { description: 'The API key is missing, unknown or revoked.', schema: errorRef },
        403: { description: 'The API key does not have the scope this action needs, or the plan does not include it.', schema: errorRef },
      },
    }
  }

  return {
    swagger: '2.0',
    info: {
      title: 'Antwork',
      description:
        'Antwork is a social media scheduler for LinkedIn, X, Instagram, Facebook, TikTok, YouTube, Threads, Bluesky, Pinterest and more. Create draft posts, add media, and schedule or publish them from your flows and agents.',
      version: '1.0',
      contact: { name: 'Antwork support', url: 'https://antwork.io/docs/api', email: 'iker.gonzalez@antwork.io' },
    },
    host: 'antwork.io',
    basePath: '/api/v1',
    schemes: ['https'],
    consumes: [],
    produces: [],
    paths,
    definitions,
    parameters: {},
    responses: {},
    securityDefinitions: { API_Key: { type: 'apiKey', in: 'header', name: 'Authorization' } },
    security: [{ API_Key: [] }],
    tags: [],
    'x-ms-connector-metadata': [
      { propertyName: 'Website', propertyValue: 'https://antwork.io' },
      { propertyName: 'Privacy policy', propertyValue: 'https://antwork.io/privacy' },
      { propertyName: 'Categories', propertyValue: 'Marketing;Social Media' },
    ],
  }
}

const json = JSON.stringify(build(), null, 2) + '\n'
if (process.argv.includes('--check')) {
  let current = ''
  try { current = readFileSync(OUT, 'utf8') } catch {}
  if (current !== json) {
    console.error('integrations/power-platform/apiDefinition.swagger.json is stale: run node integrations/power-platform/build.mjs')
    process.exit(1)
  }
} else {
  writeFileSync(OUT, json)
  console.log(`wrote ${OUT}`)
}
