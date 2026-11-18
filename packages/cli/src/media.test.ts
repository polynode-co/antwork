import { mkdtempSync, readFileSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { UsageError } from './args.js'
import {
  MAX_IMAGE_BYTES,
  MAX_VIDEO_PDF_BYTES,
  MEDIA_TYPES,
  addMedia,
  batchSucceeded,
  formatBatch,
  parseAttach,
  planFiles,
} from './media.js'
import * as store from './store.js'

const REPO = resolve(__dirname, '../../..')

function dir(): string {
  return mkdtempSync(join(tmpdir(), 'antwork-media-'))
}

/** A file of exactly `size` bytes, so the fake upload endpoint can tell files apart by size. */
function file(at: string, name: string, size: number): string {
  const path = join(at, name)
  writeFileSync(path, Buffer.alloc(size, 1))
  return path
}

describe('media add: server limits', () => {
  // The CLI ships without repo files, so its copy of the limits is written
  // out. These fail the day the server's numbers or types move without it.
  it('matches uploadLimits in platform-rules.json', () => {
    const rules = JSON.parse(readFileSync(join(REPO, 'src/lib/platforms/common/platform-rules.json'), 'utf8'))
    expect(MAX_IMAGE_BYTES).toBe(rules.uploadLimits.imageBytes)
    expect(MAX_VIDEO_PDF_BYTES).toBe(rules.uploadLimits.videoPdfBytes)
  })

  it('accepts exactly the mime types the upload endpoint allows', () => {
    const py = readFileSync(join(REPO, 'agent-service/app/storage/firebase_storage.py'), 'utf8')
    const allowed = new Set<string>()
    for (const m of py.matchAll(/_ALLOWED_UPLOAD_MIMES_\w+ = frozenset\(\s*\{([^}]*)\}/g)) {
      for (const t of (m[1] ?? '').matchAll(/"([^"]+)"/g)) allowed.add(t[1] as string)
    }
    expect(allowed.size).toBeGreaterThan(0)
    expect(new Set(Object.values(MEDIA_TYPES))).toEqual(allowed)
  })
})

describe('media add: checks before upload', () => {
  it('reports every bad file at once, as a usage error', () => {
    const d = dir()
    const good = file(d, 'clip.mp4', 4)
    const text = file(d, 'notes.txt', 4)
    const empty = file(d, 'empty.png', 0)
    const big = join(d, 'huge.jpg')
    writeFileSync(big, '')
    truncateSync(big, MAX_IMAGE_BYTES + 1)

    let thrown: unknown
    try {
      planFiles([good, text, empty, big, join(d, 'missing.mov'), join(d, '*.mp4'), d])
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(UsageError)
    const message = (thrown as Error).message
    expect(message).toContain('Nothing was uploaded')
    expect(message).toContain('notes.txt: not a supported type')
    expect(message).toContain('empty.png: empty file')
    expect(message).toContain('huge.jpg: 10 MB is over the 10 MB limit for images')
    expect(message).toContain('missing.mov: no such file')
    expect(message).toContain('quoted pattern is not expanded')
    expect(message).toContain(`${d}: not a file`)
    expect(message).not.toContain('clip.mp4')
  })

  it('plans good files with their type, case-insensitively', () => {
    const d = dir()
    expect(planFiles([file(d, 'A.MOV', 3), file(d, 'b.pdf', 2)])).toEqual([
      { path: join(d, 'A.MOV'), name: 'A.MOV', mimeType: 'video/quicktime', byteSize: 3 },
      { path: join(d, 'b.pdf'), name: 'b.pdf', mimeType: 'application/pdf', byteSize: 2 },
    ])
  })

  it('maps --attach to one post per file, or one post for all', () => {
    expect(parseAttach(undefined, 3)).toEqual({ kind: 'none' })
    expect(parseAttach('p1,p2, p3', 3)).toEqual({ kind: 'paired', postIds: ['p1', 'p2', 'p3'] })
    expect(parseAttach('p1', 3)).toEqual({ kind: 'together', postId: 'p1' })
    expect(parseAttach('p1', 1)).toEqual({ kind: 'paired', postIds: ['p1'] })
    expect(() => parseAttach('p1,p2', 3)).toThrow(UsageError)
    expect(() => parseAttach(',', 3)).toThrow(UsageError)
  })
})

describe('media add: uploads', () => {
  const original = process.env.ANTWORK_CREDENTIALS
  const realFetch = global.fetch
  let toolCalls: Array<Record<string, unknown>>
  let inFlight: number
  let maxInFlight: number
  /** PUT answers by file size: a status and body, and an optional delay. */
  let putFor: (size: number) => { status?: number; body?: Record<string, unknown>; delayMs?: number }
  /** When set, every add_media ticket call answers this error. */
  let ticketError: string | undefined

  beforeEach(() => {
    process.env.ANTWORK_CREDENTIALS = join(dir(), 'credentials.json')
    store.save({
      clientId: 'mcp_abc',
      refreshToken: 'rt_1',
      scope: 'read write publish media',
      mcpUrl: 'https://api.antwork.io/mcp',
      updatedAt: '2026-08-24T00:00:00.000Z',
    })
    toolCalls = []
    inFlight = 0
    maxInFlight = 0
    putFor = () => ({})
    ticketError = undefined
    let tickets = 0
    const ticketPosts = new Map<string, unknown>()
    const json = (body: unknown) =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response)

    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('oauth-protected-resource')) return json({ authorization_servers: ['https://api.antwork.io'] })
      if (url.includes('oauth-authorization-server')) {
        return json({
          authorization_endpoint: 'https://api.antwork.io/oauth/authorize',
          token_endpoint: 'https://api.antwork.io/oauth/token',
          registration_endpoint: 'https://api.antwork.io/oauth/register',
        })
      }
      if (url.includes('/oauth/token')) return json({ access_token: 'at_1' })
      if (url.includes('/uploads/')) {
        const size = (init?.body as Blob).size
        inFlight++
        maxInFlight = Math.max(maxInFlight, inFlight)
        const answer = putFor(size)
        await new Promise((r) => setTimeout(r, answer.delayMs ?? 5))
        inFlight--
        const status = answer.status ?? 200
        const body = answer.body ?? {
          success: true,
          mediaId: `m${size}`,
          url: `https://cdn.test/m${size}`,
          type: 'video',
          byteSize: size,
          attached: ticketPosts.get(url) ?? [],
          notAttached: [],
        }
        return { ok: status < 400, status, text: () => Promise.resolve(JSON.stringify(body)) } as Response
      }
      const rpc = JSON.parse(String(init?.body))
      const args = rpc.params.arguments as Record<string, unknown>
      toolCalls.push(args)
      if (args.upload && ticketError) {
        return json({ jsonrpc: '2.0', id: 1, result: { structuredContent: { error: ticketError } } })
      }
      if (args.upload) {
        const ticketUrl = `https://api.antwork.io/uploads/t${++tickets}`
        ticketPosts.set(ticketUrl, args.attach_to_post_ids ?? [])
        return json({ jsonrpc: '2.0', id: 1, result: { structuredContent: { uploadUrl: ticketUrl, method: 'PUT' } } })
      }
      return json({
        jsonrpc: '2.0',
        id: 1,
        result: { structuredContent: { success: true, attached: args.attach_to_post_ids, notAttached: [] } },
      })
    }) as unknown as typeof fetch
  })

  afterEach(() => {
    global.fetch = realFetch
    if (original === undefined) delete process.env.ANTWORK_CREDENTIALS
    else process.env.ANTWORK_CREDENTIALS = original
  })

  it('uploads every file, at most three at a time, each on its own post', async () => {
    const d = dir()
    const paths = [1, 2, 3, 4, 5, 6, 7].map((n) => file(d, `clip${n}.mp4`, n))
    const files = planFiles(paths)
    const posts = paths.map((_, i) => `p${i + 1}`)

    const batch = await addMedia(files, { attach: parseAttach(posts.join(','), files.length), workspaceId: 'Acme' })

    expect(maxInFlight).toBeLessThanOrEqual(3)
    expect(maxInFlight).toBeGreaterThan(1)
    expect(batch).toMatchObject({ uploaded: 7, failed: 0, skipped: 0 })
    expect(batchSucceeded(batch)).toBe(true)
    expect(batch.retry).toBeUndefined()
    // Results stay in the order given, whatever order the uploads finished in.
    expect(batch.results.map((r) => r.mediaId)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'])
    expect(batch.results.map((r) => r.attached)).toEqual(posts.map((p) => [p]))
    // One add_media ticket per file, with its type and size, and nothing else.
    expect(toolCalls).toHaveLength(7)
    expect(toolCalls).toContainEqual({
      upload: { mime_type: 'video/mp4', byte_size: 3 },
      attach_to_post_ids: ['p3'],
      workspace_id: 'Acme',
    })
  })

  it('attaches a set to one post in the order given, not the order uploads finished', async () => {
    const d = dir()
    const files = planFiles([file(d, 'a.png', 30), file(d, 'b.png', 20), file(d, 'c.png', 10)])
    // The first file finishes last.
    putFor = (size) => ({ delayMs: size })

    const batch = await addMedia(files, { attach: parseAttach('post1', 3) })

    expect(batch.attach).toMatchObject({ postId: 'post1', status: 'attached' })
    const tickets = toolCalls.filter((c) => c.upload)
    expect(tickets.every((c) => c.attach_to_post_ids === undefined)).toBe(true)
    expect(toolCalls[toolCalls.length - 1]).toEqual({ media_ids: ['m30', 'm20', 'm10'], attach_to_post_ids: ['post1'] })
    expect(batchSucceeded(batch)).toBe(true)
  })

  it('fails one file alone and says how to finish the rest', async () => {
    const d = dir()
    const files = planFiles([file(d, 'a.mp4', 1), file(d, 'b.mp4', 2), file(d, 'c.mp4', 3)])
    putFor = (size) =>
      size === 2 ? { status: 415, body: { error: 'unsupported_type', message: 'Not a video.' } } : {}

    const batch = await addMedia(files, { attach: parseAttach('p1,p2,p3', 3) })

    expect(batch).toMatchObject({ uploaded: 2, failed: 1, skipped: 0 })
    expect(batch.results[1]).toMatchObject({ status: 'failed', error: 'Not a video.' })
    expect(batchSucceeded(batch)).toBe(false)
    expect(batch.retry).toBe(`antwork media add ${join(d, 'b.mp4')} --attach p2`)
    const table = formatBatch(batch)
    expect(table).toMatch(/^FILE\s+STATUS\s+MEDIA ID\s+URL \/ ERROR/)
    expect(table).toContain('Not a video.')
    expect(table).toContain('2 uploaded, 1 failed, 0 not started.')
  })

  it('stops starting files when storage is full', async () => {
    const d = dir()
    const files = planFiles([1, 2, 3, 4].map((n) => file(d, `${n}.mp4`, n)))
    putFor = (size) =>
      size === 2 ? { status: 402, body: { error: 'storage_limit_reached', message: 'Storage is full.' } } : {}

    const batch = await addMedia(files, { concurrency: 1 })

    expect(batch).toMatchObject({ uploaded: 1, failed: 1, skipped: 2 })
    expect(batch.results[3]).toMatchObject({ status: 'skipped', error: 'Not started: Storage is full.' })
    expect(toolCalls).toHaveLength(2)
  })

  it('stops on a refused ticket, which every later file would meet too', async () => {
    const d = dir()
    const files = planFiles([1, 2, 3].map((n) => file(d, `${n}.mp4`, n)))
    ticketError = 'Which workspace? You have two.'

    const batch = await addMedia(files, { concurrency: 1 })

    expect(batch).toMatchObject({ uploaded: 0, failed: 1, skipped: 2 })
    expect(batch.results[0]?.error).toContain('Which workspace?')
  })

  it('attaches nothing to a single post unless every file uploaded', async () => {
    const d = dir()
    const files = planFiles([file(d, 'a.png', 1), file(d, 'b.png', 2)])
    putFor = (size) => (size === 1 ? { status: 400, body: { error: 'empty_file', message: 'Truncated.' } } : {})

    const batch = await addMedia(files, { attach: parseAttach('post1', 2) })

    expect(batch.attach).toMatchObject({ status: 'skipped' })
    expect(toolCalls.some((c) => c.media_ids)).toBe(false)
    expect(batch.retry).toBe(`antwork media add ${join(d, 'a.png')} ${join(d, 'b.png')} --attach post1`)
    expect(batchSucceeded(batch)).toBe(false)
  })
})
