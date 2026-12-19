/**
 * `ingestUrl` (`src/lib/media/ingest-url.ts`) behind the internal
 * `media-ingest` route: the agent's `add_media(url=…)` once
 * `MEDIA_INGEST_VIA_NEXT` is on, and `POST /api/v1/media` `{url}`.
 *
 * Each case in `test/fixtures/media-ingest-contract.json` is a link and what
 * it answers (bytes, a status, a refusal). It runs through the route against
 * a fake fetch, storage and Firestore, and the route's answer and the library
 * record must equal the committed `expected`. The agent's pytest
 * (`tests/mcp/test_media_ingest_via_next.py`) feeds those answers to the tool
 * with the switch on and runs the Python store with it off: both must give the
 * same tool result. So this file pins the TS port, and that one pins it to
 * the Python.
 *
 * `MEDIA_INGEST_CONTRACT_WRITE=1 npx jest internal-media-ingest` rewrites `expected`.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  url: string
  remote: { bytes?: string; repeat?: number; status?: number; headers?: Record<string, string>; finalUrl?: string; throw?: 'blocked' | 'too_large' | 'timeout' | 'reset' | 'nxdomain' }
  expected?: { status: number; body: Doc; record: Doc | null }
}

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/media-ingest-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as { workspaceId: string; actorId: string; cases: Case[] }
const WID = fixture.workspaceId

let added: Doc[]
let stored: Array<{ id: string; data: Doc }>
let saved: Array<{ path: string; contentType: string; size: number }>
let saveOptions: Array<{ resumable?: boolean }>
let current: Case

jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomBytes: () => Buffer.from('a1b2c3d4', 'hex'),
  randomUUID: () => 'tok-0000',
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  isWorkspaceMember: jest.fn(async (actor: string, wid: string) => actor === 'u1' && wid === 'ws1'),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/media/storage-limit', () => ({
  ...jest.requireActual('@/lib/media/storage-limit'),
  checkMediaStorage: jest.fn(async () => ({ ok: true })),
  workspaceOwnerStorage: jest.fn(async () => ({ ownerId: 'u1', usedBytes: 0, limitBytes: null, limitGb: null, tier: null, trialPlan: null })),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 }),
  ),
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      add: async (doc: Doc) => {
        if (name !== 'media') throw new Error(`unexpected add on ${name}`)
        added.push(doc)
        return { id: 'm1' }
      },
      where: (field: string, _op: string, value: unknown) => ({
        limit: () => ({
          get: async () => ({
            docs: stored.filter((d) => d.data[field] === value).map((d) => ({ id: d.id, data: () => d.data })),
          }),
        }),
      }),
    }),
  }),
  getAdminStorage: () => ({
    bucket: () => ({
      name: 'bkt',
      file: (path: string) => ({
        save: async (data: Buffer, opts: { resumable?: boolean; metadata: { contentType: string } }) => {
          saveOptions.push({ resumable: opts.resumable })
          saved.push({ path, contentType: opts.metadata.contentType, size: data.length })
        },
      }),
    }),
  }),
}))
jest.mock('@/lib/ssrf-safe-fetch', () => {
  const actual = jest.requireActual('@/lib/ssrf-safe-fetch')
  return {
    ...actual,
    ssrfSafeFetch: jest.fn(async () => {
      const r = current.remote
      if (r.throw === 'blocked') throw new actual.SsrfError('Blocked private IP literal: 169.254.169.254')
      if (r.throw === 'too_large') throw new actual.SsrfError('Response exceeds 104857600 bytes')
      if (r.throw === 'timeout') throw Object.assign(new Error('aborted'), { name: 'AbortError' })
      if (r.throw === 'nxdomain') throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' })
      if (r.throw === 'reset') throw new TypeError('fetch failed')
      const one = Buffer.from(r.bytes ?? '', 'base64')
      const body = r.repeat ? Buffer.concat([one, Buffer.alloc(r.repeat)]) : one
      return { status: r.status ?? 200, ok: (r.status ?? 200) < 300, headers: new Headers(r.headers ?? {}), body, finalUrl: r.finalUrl ?? current.url }
    }),
  }
})

import { POST } from '@/app/api/internal/workspace/[workspaceId]/media-ingest/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'
import { ssrfSafeFetch } from '@/lib/ssrf-safe-fetch'
import { reportServerError } from '@/lib/server-error-reporting'
import {
  classifyMediaBytes,
  INGEST_REUSE_MS,
  MEDIA_FETCH_HEADERS,
  remoteErrorCode,
  sniffMediaType,
  sourceUrlHash,
  WIKIMEDIA_FETCH_HEADERS,
} from '@/lib/media/ingest-url'
import { checkMediaStorage, workspaceOwnerStorage } from '@/lib/media/storage-limit'

const call = (workspaceId: string, body: unknown) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  POST({ json: async () => body } as any, { params: Promise.resolve({ workspaceId }) })

beforeAll(() => jest.spyOn(Date, 'now').mockReturnValue(1_790_000_000_000))
afterAll(() => jest.restoreAllMocks())
beforeEach(() => {
  jest.clearAllMocks()
  added = []
  saved = []
  saveOptions = []
  stored = []
})

/** The library record as written, with its write time made stable. */
const record = () => {
  if (!added.length) return null
  const { uploadedAt, ...rest } = added[0]
  return { ...rest, uploadedAt: uploadedAt instanceof Date ? 'date' : uploadedAt }
}

describe('media-ingest contract fixture', () => {
  const write = process.env.MEDIA_INGEST_CONTRACT_WRITE === '1'
  afterAll(() => {
    if (write) writeFileSync(FIXTURE_PATH, `${JSON.stringify(fixture, null, 2)}\n`)
  })

  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    current = c
    const res = await call(WID, { actorId: fixture.actorId, url: c.url })
    const actual = { status: res.status, body: (await res.json()) as Doc, record: record() }
    if (write) c.expected = actual
    expect(actual).toEqual(c.expected)
  })
})

describe('POST /api/internal/workspace/[workspaceId]/media-ingest', () => {
  it('is 401 without an OIDC token, and fetches nothing', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(false)
    expect((await call(WID, { actorId: 'u1', url: 'https://example.com/a.png' })).status).toBe(401)
    expect(ssrfSafeFetch).not.toHaveBeenCalled()
  })

  it('is 403 when the actor is not in the workspace', async () => {
    expect((await call('ws2', { actorId: 'u1', url: 'https://example.com/a.png' })).status).toBe(403)
  })

  it.each([
    ['no actor', { url: 'https://example.com/a.png' }],
    ['no url', { actorId: 'u1' }],
    ['a blank url', { actorId: 'u1', url: ' ' }],
  ])('refuses %s with invalid_arguments', async (_label, body) => {
    const res = await call(WID, body)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('invalid_arguments')
  })

  it('fetches as the agent does: http(s), default ports, five redirects, the URL-fetch cap, 60s', async () => {
    current = fixture.cases[0]
    await call(WID, { actorId: 'u1', url: current.url })
    expect(ssrfSafeFetch).toHaveBeenLastCalledWith(current.url, {
      allowedProtocols: ['http:', 'https:'],
      defaultPortOnly: true,
      maxBytes: 104857600,
      timeoutMs: 60000,
      maxRedirects: 5,
      headers: MEDIA_FETCH_HEADERS,
    })
    expect(MEDIA_FETCH_HEADERS['User-Agent']).toMatch(/AntworkMediaFetch/)
  })

  it('reads the S3/CloudFront error code from a refusal body, for logs only', () => {
    expect(remoteErrorCode(Buffer.from('<?xml version="1.0"?><Error><Code>AccessDenied</Code><Message>x</Message></Error>'))).toBe('AccessDenied')
    expect(remoteErrorCode(Buffer.from('<html>nope</html>'))).toBeNull()
  })

  it('stores under the workspace media folder, named from the sniffed type, with a download token', async () => {
    current = fixture.cases.find((c) => c.name === 'png_from_a_cdn')!
    const body = (await (await call(WID, { actorId: 'u1', url: current.url })).json()) as Doc
    expect(saved).toEqual([{ path: 'workspaces/ws1/media/upload-1790000000000-a1b2c3d4.png', contentType: 'image/png', size: expect.any(Number) }])
    expect(body.url).toBe(
      'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws1%2Fmedia%2Fupload-1790000000000-a1b2c3d4.png?alt=media&token=tok-0000',
    )
  })

  it("checks the owner's media storage with the fetched size, and stores nothing past it", async () => {
    current = fixture.cases.find((c) => c.name === 'png_from_a_cdn')!
    ;(checkMediaStorage as jest.Mock).mockResolvedValueOnce({
      ok: false,
      refusal: {
        code: 'storage_limit_reached',
        message: 'The 1 GB of media storage included in the Free plan is full.',
        userMessage: 'Your Free plan includes 1 GB of media storage across your workspaces.',
        upgradeUrl: 'https://antwork.io/billing?reason=storage_limit&ref=mcp_storage',
        upgradeHref: '/billing?plan=builder&reason=storage_limit',
        nextPlan: 'builder',
        usedBytes: 1,
        limitBytes: 1,
        incomingBytes: 1,
      },
    })
    const res = await call(WID, { actorId: 'u1', url: current.url })
    expect(res.status).toBe(402)
    expect(await res.json()).toMatchObject({
      error: 'storage_limit_reached',
      userMessage: 'Your Free plan includes 1 GB of media storage across your workspaces.',
      upgradeUrl: 'https://antwork.io/billing?reason=storage_limit&ref=mcp_storage',
    })
    expect(checkMediaStorage).toHaveBeenCalledWith({ workspaceId: WID, actorId: 'u1', incomingBytes: expect.any(Number), storage: expect.any(Promise) })
    expect((checkMediaStorage as jest.Mock).mock.calls[0][0].incomingBytes).toBeGreaterThan(0)
    expect(saved).toEqual([])
    expect(added).toEqual([])
  })

  it('writes the bytes in one request, not a resumable session', async () => {
    current = fixture.cases.find((c) => c.name === 'png_from_a_cdn')!
    await call(WID, { actorId: 'u1', url: current.url })
    expect(saveOptions).toEqual([{ resumable: false }])
  })

  it("reads the owner's plan while the link downloads, and hands that read to the check", async () => {
    current = fixture.cases.find((c) => c.name === 'png_from_a_cdn')!
    const order: string[] = []
    ;(workspaceOwnerStorage as jest.Mock).mockImplementationOnce(async () => {
      order.push('plan')
      return { ownerId: 'u1', usedBytes: 0, limitBytes: null, limitGb: null, tier: null, trialPlan: null }
    })
    const realFetch = (ssrfSafeFetch as jest.Mock).getMockImplementation()!
    ;(ssrfSafeFetch as jest.Mock).mockImplementationOnce(async (...args: unknown[]) => {
      order.push('fetch')
      return realFetch(...args)
    })
    await call(WID, { actorId: 'u1', url: current.url })
    expect(order).toEqual(['plan', 'fetch'])
    expect(workspaceOwnerStorage).toHaveBeenCalledWith(WID, 'u1', { measure: false })
    const passed = (checkMediaStorage as jest.Mock).mock.calls[0][0].storage
    expect(passed).toBe((workspaceOwnerStorage as jest.Mock).mock.results[0].value)
  })

  it('answers and logs where the time went, phase by phase', async () => {
    current = fixture.cases.find((c) => c.name === 'png_from_a_cdn')!
    const info = jest.spyOn(console, 'info').mockImplementation(() => {})
    try {
      const res = await call(WID, { actorId: 'u1', url: current.url })
      expect(res.headers.get('Server-Timing')).toMatch(
        /^lookup;dur=\d+, fetch;dur=\d+, check;dur=\d+, store;dur=\d+, register;dur=\d+$/,
      )
      expect(info).toHaveBeenCalledWith(
        expect.stringMatching(/^\[ingest-url\] \S+ stored \d+ bytes: lookup=\d+ms fetch=\d+ms check=\d+ms store=\d+ms register=\d+ms$/),
      )
    } finally {
      info.mockRestore()
    }
  })

  it('times a refused link up to its fetch, and keeps the plan read from going unhandled', async () => {
    current = { name: 'gone', url: 'https://example.com/gone.png', remote: { status: 404 } }
    ;(workspaceOwnerStorage as jest.Mock).mockImplementationOnce(async () => {
      throw new Error('firestore down')
    })
    const res = await call(WID, { actorId: 'u1', url: current.url })
    expect(await res.json()).toEqual({ failure: { code: 'remote_http_error', status: 404 } })
    expect(res.headers.get('Server-Timing')).toMatch(/^lookup;dur=\d+, fetch;dur=\d+$/)
    expect(checkMediaStorage).not.toHaveBeenCalled()
  })

  it('reports a storage failure and answers storage_failed', async () => {
    current = fixture.cases.find((c) => c.name === 'png_from_a_cdn')!
    const storage = jest.requireMock('@/lib/firebase-admin') as { getAdminStorage: () => unknown }
    const original = storage.getAdminStorage
    storage.getAdminStorage = () => ({ bucket: () => ({ name: 'bkt', file: () => ({ save: async () => { throw new Error('403') } }) }) })
    try {
      const body = (await (await call(WID, { actorId: 'u1', url: current.url })).json()) as Doc
      expect(body).toEqual({ failure: { code: 'storage_failed' } })
      expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), 'media.ingest_url_store', { distinctId: 'u1', workspaceId: WID })
      expect(added).toEqual([])
    } finally {
      storage.getAdminStorage = original
    }
  })
})

describe('sniffing, as `sniff_media_type`', () => {
  const b = (s: string, at = 0) => Buffer.concat([Buffer.alloc(at), Buffer.from(s, 'latin1')])
  it.each([
    [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png'],
    [Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg'],
    [b('GIF89a'), 'image/gif'],
    [Buffer.concat([b('RIFF'), Buffer.alloc(4), b('WEBP')]), 'image/webp'],
    [b('%PDF-1.7'), 'application/pdf'],
    [Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), 'video/webm'],
    [Buffer.concat([Buffer.alloc(4), b('ftypavif')]), 'image/avif'],
    [Buffer.concat([Buffer.alloc(4), b('ftypheic')]), null],
    [Buffer.concat([Buffer.alloc(4), b('ftypqt  ')]), 'video/quicktime'],
    [Buffer.concat([Buffer.alloc(4), b('ftypisom')]), 'video/mp4'],
    [b('<svg xmlns="http://www.w3.org/2000/svg"/>'), null],
  ])('%#', (data, type) => expect(sniffMediaType(data)).toBe(type))

  it('holds an image to the image cap and a video to the URL cap', () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(10 * 1024 * 1024)])
    expect(classifyMediaBytes(png, 104857600)).toEqual({ code: 'too_large', size: png.length, maxSize: 10485760 })
  })
})

describe('a link stored in the last 24 hours is reused, not fetched again', () => {
  // Prd 2026-10-25: one scheduler re-attached the same OneDrive video every 30
  // seconds, re-downloading it until the agent's URL limit refused the rest.
  const LINK = 'https://onedrive.live.com/download?resid=ABC&authkey=secret'
  const storedCopy = (over: Doc = {}) => ({
    id: 'm_old',
    data: {
      workspaceId: WID,
      url: 'https://firebasestorage.googleapis.com/v0/b/bkt/o/old.mp4?alt=media',
      type: 'video',
      size: 1234,
      durationSeconds: 12,
      mimeType: 'video/mp4',
      sourceUrlHash: sourceUrlHash(LINK),
      uploadedAt: new Date(Date.now() - 60_000),
      ...over,
    },
  })

  it('answers with the stored file and fetches nothing', async () => {
    stored = [storedCopy()]
    const res = await call(WID, { actorId: 'u1', url: LINK })
    expect(await res.json()).toEqual({
      mediaId: 'm_old',
      url: 'https://firebasestorage.googleapis.com/v0/b/bkt/o/old.mp4?alt=media',
      type: 'video',
      mimeType: 'video/mp4',
      size: 1234,
      durationSeconds: 12,
      reused: true,
    })
    expect(ssrfSafeFetch).not.toHaveBeenCalled()
    expect(added).toEqual([])
  })

  it.each([
    ['older than a day', { ageMs: INGEST_REUSE_MS + 1000 }],
    ['in another workspace', { workspaceId: 'ws2' }],
  ])('fetches again when the stored copy is %s', async (_label, { ageMs, ...over }: Doc & { ageMs?: number }) => {
    // The clock is mocked in beforeAll, after this table is built: age it here.
    stored = [storedCopy(ageMs ? { ...over, uploadedAt: new Date(Date.now() - ageMs) } : over)]
    current = { url: LINK, remote: { status: 403 } } as unknown as Case
    await call(WID, { actorId: 'u1', url: LINK })
    expect(ssrfSafeFetch).toHaveBeenCalledTimes(1)
  })

  it('keeps only a hash of the link, never the link', async () => {
    current = fixture.cases[0]
    await call(WID, { actorId: 'u1', url: current.url })
    expect(added[0].sourceUrlHash).toBe(sourceUrlHash(current.url))
    expect(JSON.stringify(added[0])).not.toContain(current.url)
  })

  it('reuseOnly answers a miss without fetching', async () => {
    const res = await call(WID, { actorId: 'u1', url: LINK, reuseOnly: true })
    expect(await res.json()).toEqual({ reuseMiss: true })
    expect(ssrfSafeFetch).not.toHaveBeenCalled()
  })
})

describe('drive share links', () => {
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200)]).toString('base64')
  const PAGE = Buffer.from(`<!DOCTYPE html><html><head><title>Sign in</title></head>${' '.repeat(200)}`).toString('base64')
  const DRIVE = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=sharing'
  const ingest = async (url: string, remote: Case['remote']) => {
    current = { name: 'drive', url, remote }
    const res = await call(WID, { actorId: 'u1', url })
    return { status: res.status, body: (await res.json()) as Doc }
  }

  it('fetches a Drive file link from the file behind it, named as Drive names it', async () => {
    const { body } = await ingest(DRIVE, {
      bytes: PNG,
      headers: { 'content-disposition': `attachment; filename="x.png"; filename*=UTF-8''Example%20day.png` },
    })
    expect((ssrfSafeFetch as jest.Mock).mock.calls[0][0]).toBe(
      'https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOpQrStUvWxYz012345&export=download&confirm=t',
    )
    expect(body).toMatchObject({ mediaId: 'm1', type: 'image', reused: false })
    expect(added[0]).toMatchObject({ name: 'Example day.png', sourceUrlHash: sourceUrlHash(DRIVE) })
  })

  it('answers private_link when Google sends a sign-in page instead of the file', async () => {
    const { body } = await ingest(DRIVE, { bytes: PAGE, finalUrl: 'https://accounts.google.com/v3/signin/identifier?continue=x' })
    expect(body).toEqual({ failure: { code: 'private_link', provider: 'google_drive', reason: 'restricted' } })
    expect(saved).toEqual([])
  })

  it('answers private_link with the status for a 403 or 404 from Google', async () => {
    const { body } = await ingest(DRIVE, { bytes: PAGE, status: 404 })
    expect(body).toEqual({ failure: { code: 'private_link', provider: 'google_drive', status: 404, reason: 'not_found' } })
    const forbidden = await ingest(DRIVE, { bytes: PAGE, status: 403 })
    expect(forbidden.body).toEqual({ failure: { code: 'private_link', provider: 'google_drive', status: 403, reason: 'restricted' } })
  })

  it('follows the download behind the virus-scan page Drive puts before a large file', async () => {
    const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345'
    const warning = Buffer.from(
      `<!DOCTYPE html><html><head><title>Google Drive - Virus scan warning</title></head><body>` +
        `<form id="download-form" action="https://drive.usercontent.google.com/download" method="get">` +
        `<input type="submit" id="uc-download-link" value="Download anyway"/>` +
        `<input type="hidden" name="id" value="${ID}"><input type="hidden" name="export" value="download">` +
        `<input type="hidden" name="confirm" value="t"><input type="hidden" name="uuid" value="5a1b2c3d-0000-4e5f-9a8b-123456789abc">` +
        `</form></body></html>`,
    ).toString('base64')
    const fetchMock = ssrfSafeFetch as jest.Mock
    const answer = (bytes: string) => ({ status: 200, ok: true, headers: new Headers(), body: Buffer.from(bytes, 'base64'), finalUrl: 'https://drive.usercontent.google.com/download' })
    fetchMock.mockImplementationOnce(async () => answer(warning)).mockImplementationOnce(async () => answer(PNG))
    const { body } = await ingest(DRIVE, { bytes: PNG })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][0]).toBe(
      `https://drive.usercontent.google.com/download?id=${ID}&export=download&confirm=t&uuid=5a1b2c3d-0000-4e5f-9a8b-123456789abc`,
    )
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ maxRedirects: 5, defaultPortOnly: true })
    expect(body).toMatchObject({ mediaId: 'm1', type: 'image', reused: false })
  })

  it('tells Drive\'s download quota page from a private file', async () => {
    const quota = Buffer.from(
      `<!DOCTYPE html><html><head><title>Google Drive - Quota exceeded</title></head><body>` +
        `Sorry, you can't view or download this file at this time. Too many users have viewed or downloaded this file recently.</body></html>`,
    ).toString('base64')
    const { body } = await ingest(DRIVE, { bytes: quota })
    expect(body).toEqual({ failure: { code: 'private_link', provider: 'google_drive', reason: 'quota_exceeded' } })
    expect(ssrfSafeFetch).toHaveBeenCalledTimes(1)
  })

  it('fetches a OneDrive link through the shares API, and a refused one is private_link', async () => {
    const ONEDRIVE = 'https://1drv.ms/i/s!AkGh3xyzAbCdEfGh?e=AbC123'
    const { body } = await ingest(ONEDRIVE, { bytes: PNG })
    expect((ssrfSafeFetch as jest.Mock).mock.calls[0][0]).toBe(
      `https://api.onedrive.com/v1.0/shares/u!${Buffer.from(ONEDRIVE).toString('base64url')}/root/content`,
    )
    expect(body).toMatchObject({ mediaId: 'm1', type: 'image' })

    const refused = await ingest('https://1drv.ms/v/s!AnotherOne123?e=x', { bytes: Buffer.from('{"error":{}}').toString('base64'), status: 500 })
    expect(refused.body).toEqual({ failure: { code: 'private_link', provider: 'onedrive', status: 500 } })
  })

  it('refuses a folder link without fetching it', async () => {
    const { body } = await ingest('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp', { bytes: PNG })
    expect(body).toEqual({ failure: { code: 'folder_link', provider: 'google_drive' } })
    expect(ssrfSafeFetch).not.toHaveBeenCalled()
  })

  it('leaves any other link, and its name, as it was', async () => {
    await ingest('https://cdn.example.com/a/photo.png', { bytes: PNG, headers: { 'content-disposition': 'attachment; filename="other.png"' } })
    expect((ssrfSafeFetch as jest.Mock).mock.calls[0][0]).toBe('https://cdn.example.com/a/photo.png')
    expect(added[0]).toMatchObject({ name: 'photo.png' })
  })

  it.each([
    ['https://www.canva.com/design/DAGabc123/xyz/edit', 'canva'],
    ['https://canva.link/abc123', 'canva'],
    ['https://ai.invideo.io/watch/abc', 'invideo'],
  ])('refuses the design-tool page %s as design_link without fetching it', async (url, provider) => {
    const { body } = await ingest(url, { bytes: PAGE })
    expect(body).toEqual({ failure: { code: 'design_link', provider } })
    expect(ssrfSafeFetch).not.toHaveBeenCalled()
  })

  it("fetches a Canva export link, which is a file on Canva's download host", async () => {
    await ingest('https://export-download.canva.com/abc/1.png?X-Amz-Signature=x', { bytes: PNG })
    expect(ssrfSafeFetch).toHaveBeenCalledTimes(1)
  })

  const COMMONS = 'https://upload.wikimedia.org/wikipedia/commons/a/a9/Example.png'

  it("names itself to Wikimedia as its User-Agent policy asks, and waits out one short Retry-After", async () => {
    ;(ssrfSafeFetch as jest.Mock).mockImplementationOnce(async () => ({
      status: 429, ok: false, headers: new Headers({ 'retry-after': '0' }), body: Buffer.from('slow down'), finalUrl: COMMONS,
    }))
    const { body } = await ingest(COMMONS, { bytes: PNG })
    expect(ssrfSafeFetch).toHaveBeenCalledTimes(2)
    expect((ssrfSafeFetch as jest.Mock).mock.calls[0][1].headers).toBe(WIKIMEDIA_FETCH_HEADERS)
    expect(WIKIMEDIA_FETCH_HEADERS['User-Agent']).toMatch(/^AntworkBot\/1\.0 \(https:\/\/antwork\.io; .+@antwork\.io\)$/)
    expect(body).toMatchObject({ mediaId: 'm1', type: 'image' })
  })

  it('does not wait out a long Retry-After from Wikimedia, nor retry any other host', async () => {
    const long = await ingest(COMMONS, { bytes: PNG, status: 429, headers: { 'retry-after': '60' } })
    expect(long.body).toEqual({ failure: { code: 'remote_http_error', status: 429 } })
    expect(ssrfSafeFetch).toHaveBeenCalledTimes(1)
    jest.clearAllMocks()
    await ingest('https://cdn.example.com/a.png', { bytes: PNG, status: 429, headers: { 'retry-after': '0' } })
    expect(ssrfSafeFetch).toHaveBeenCalledTimes(1)
    expect((ssrfSafeFetch as jest.Mock).mock.calls[0][1].headers).toBe(MEDIA_FETCH_HEADERS)
  })
})
