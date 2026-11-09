import type { EndpointSpec } from './types'

/** `src/app/api/v1/media/route.ts`. Plain data only: see `types.ts`. */

export const listMedia: EndpointSpec = {
  method: 'GET',
  path: '/media',
  summary: 'The workspace media library, newest first.',
  scope: 'read',
  docs: '/docs/api/list-media',
  params: [
    { name: 'workspaceId', in: 'query', description: 'Required when the account has more than one workspace.', schema: { type: 'string' } },
    { name: 'type', in: 'query', description: '`image`, `video` or `document` (`pdf` is accepted for `document`).', schema: { type: 'string', enum: ['image', 'video', 'document', 'pdf'] } },
    { name: 'limit', in: 'query', description: 'Page size, 1 to 100.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 } },
    { name: 'cursor', in: 'query', description: '`nextCursor` from the previous page.', schema: { type: 'string' } },
  ],
  responses: {
    '200': { description: 'One page of media.', schema: { $ref: 'MediaList' } },
  },
  codes: ['workspace_required', 'workspace_not_found', 'invalid_filter', 'invalid_limit', 'invalid_cursor'],
  statuses: { workspace_not_found: 404 },
}

export const createMedia: EndpointSpec = {
  method: 'POST',
  path: '/media',
  summary: 'Add a file to the media library: from a public link, or a one-time address to upload one.',
  description:
    '`upload: {filename, mimeType, size}` answers a one-time `uploadUrl` (10 minutes to start, one use) on the endpoint MCP `add_media(upload=…)` uses: one PUT of the bytes stores, registers and attaches the file. `urls` (up to 10, in order) fetches each link as `url` does and answers `MediaBatch`, attaching only when every link stored a file, as MCP `add_media(urls=[…])`. Otherwise the server fetches `url` (public http(s) hosts on the default port only; every redirect re-checked), reads the type from the bytes and stores it. PNG, JPEG, GIF, WebP, AVIF up to 10 MB; MP4, MOV, WebM and PDF up to 100 MB. `attachToPostIds` appends it to those posts. Each failure carries the code MCP `add_media(url=…)` gives it. At most 20 links that store nothing (a failed fetch, not a file) per key per 10 minutes; a link that stores a file does not count. A file that would take the workspace owner\'s media storage (across all their workspaces) past their plan\'s limit is refused before it is stored, `storage_limit_reached`; nothing already stored is touched.',
  scope: 'media',
  docs: '/docs/api/upload-media',
  body: { required: true, schema: { $ref: 'MediaCreate' } },
  responses: {
    '201': {
      description: '`url`: stored, and attached where asked. `urls`: every link stored, in order. `upload`: the address to PUT the file to.',
      schema: { oneOf: [{ $ref: 'MediaCreated' }, { $ref: 'MediaBatch' }, { $ref: 'MediaUpload' }] },
    },
  },
  codes: [
    'invalid_body',
    'workspace_required',
    'workspace_not_found',
    'post_not_found',
    'url_ingest_rate_limited',
    'remote_http_error',
    'not_a_file',
    'unsupported_type',
    'too_large',
    'empty_file',
    'blocked_url',
    'fetch_timeout',
    'fetch_failed',
    'private_link',
    'folder_link',
    'design_link',
    'storage_failed',
    'storage_limit_reached',
    'idempotency_in_flight',
    'idempotency_key_reused',
  ],
  statuses: { url_ingest_rate_limited: 429, storage_failed: 500, storage_limit_reached: 402 },
  idempotent: true,
}
