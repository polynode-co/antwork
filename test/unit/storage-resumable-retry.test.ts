/**
 * Retry of a large compose upload resumes its session (#3498).
 *
 * The route opens a resumable session for large media only, bound to the
 * file's size; the client keeps that session for the `File` it was opened for,
 * so a Retry after a dropped connection asks where it stopped and sends the
 * rest instead of starting a new upload from byte 0.
 */
const verifyAuthAndSubscription = jest.fn(async () => ({ userId: 'u1' }))
const createResumableUpload = jest.fn(async () => [SESSION])
const getSignedUrl = jest.fn(async () => ['https://signed.example/put'])
const send = jest.fn()

const BUCKET = 'bucket.test'
const SESSION = `https://storage.googleapis.com/upload/storage/v1/b/${BUCKET}/o?uploadType=resumable&upload_id=S1`

jest.mock('@/lib/firebase', () => ({
  storage: {},
  auth: { currentUser: { getIdToken: async () => 'token' } },
}))
jest.mock('firebase/storage', () => ({ ref: jest.fn(), uploadBytes: jest.fn(), getDownloadURL: jest.fn(), deleteObject: jest.fn() }))
jest.mock('@/lib/firebase-admin', () => ({
  initializeAdmin: jest.fn(),
  canSignUrls: jest.fn(async () => true),
  getAdminStorage: () => ({
    bucket: () => ({
      name: BUCKET,
      file: () => ({
        createResumableUpload: (...a: unknown[]) => createResumableUpload(...(a as [])),
        getSignedUrl: (...a: unknown[]) => getSignedUrl(...(a as [])),
      }),
    }),
  }),
}))
jest.mock('@/lib/api-auth', () => ({
  verifyAuthAndSubscription: (...a: unknown[]) => verifyAuthAndSubscription(...(a as [])),
}))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async () => true) }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: jest.fn() }))
jest.mock('@/lib/media/storage-limit', () => ({
  checkMediaStorage: jest.fn(async () => ({ ok: true })),
  storageRefusalForWeb: jest.fn(),
}))
jest.mock('@/lib/media/send-with-progress', () => ({
  sendWithProgress: (...a: unknown[]) => send(...(a as [])),
}))

import { StorageService } from '@/services/storage-service'
import { POST as uploadUrl } from '@/app/api/media/upload-url/route'
import { RESUMABLE_CHUNK_BYTES } from '@/lib/media/resumable-upload'

const authorize = (body: unknown, origin = 'https://app.example') =>
  uploadUrl({
    json: async () => body,
    headers: new Headers({ origin }),
    nextUrl: new URL('https://internal.example/api/media/upload-url'),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any)

describe('/api/media/upload-url resumable sessions', () => {
  beforeEach(() => jest.clearAllMocks())

  it('opens a session bound to the type, size and the browser origin', async () => {
    const res = await authorize({ workspaceId: 'ws-1', fileName: 'clip.mp4', contentType: 'video/mp4', size: 900_000_000, kind: 'media', resumable: true })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ mode: 'resumable', sessionUrl: SESSION })
    expect(body.publicUrl).toContain(BUCKET)
    expect(createResumableUpload).toHaveBeenCalledWith({
      origin: 'https://app.example',
      metadata: { contentType: 'video/mp4', contentLength: 900_000_000 },
    })
    expect(getSignedUrl).not.toHaveBeenCalled()
  })

  it('keeps the size limit before any session is opened', async () => {
    const res = await authorize({ workspaceId: 'ws-1', fileName: 'clip.mp4', contentType: 'video/mp4', size: 5 * 1024 ** 3, kind: 'media', resumable: true })
    expect(res.status).toBe(413)
    expect(createResumableUpload).not.toHaveBeenCalled()
  })

  it('never opens one for a logo', async () => {
    const res = await authorize({ workspaceId: 'ws-1', fileName: 'logo.png', contentType: 'image/png', size: 2048, kind: 'logo', resumable: true })
    expect((await res.json()).mode).toBe('signed')
    expect(createResumableUpload).not.toHaveBeenCalled()
  })
})

describe('StorageService resumes a large upload on Retry', () => {
  const fetchMock = jest.fn()
  const originalFetch = global.fetch
  beforeAll(() => { global.fetch = fetchMock as never })
  afterAll(() => { global.fetch = originalFetch })
  beforeEach(() => {
    jest.clearAllMocks()
    fetchMock.mockReset()
    send.mockReset()
  })

  const size = RESUMABLE_CHUNK_BYTES * 2 + 1024
  // A stand-in File: only what the upload reads.
  const file = Object.assign(new Blob([new Uint8Array(size)], { type: 'video/mp4' }), { name: 'clip.mp4' }) as File

  it('asks where the session stopped and sends only the rest', async () => {
    let held = 0
    const routes: string[] = []
    fetchMock.mockImplementation(async (url: string) => {
      routes.push(url)
      if (url === '/api/media/upload-url') {
        return new Response(JSON.stringify({ mode: 'resumable', sessionUrl: SESSION, publicUrl: 'https://cdn.example/clip.mp4' }), { status: 200 })
      }
      if (url === '/api/media/upload-session') {
        return new Response(JSON.stringify({ complete: false, offset: held }), { status: 200 })
      }
      throw new Error(`unexpected ${url}`)
    })
    // First attempt: one chunk lands, then the connection is gone for good.
    let dropFrom = 1
    let calls = 0
    send.mockImplementation(async (_url: string, init: { headers: Record<string, string>; body: Blob }) => {
      calls += 1
      if (calls > dropFrom) throw new TypeError('Network request failed')
      const [, s, e] = /^bytes (\d+)-(\d+)\//.exec(init.headers['Content-Range'])!
      expect(Number(s)).toBe(held)
      held = Number(e) + 1
      return held === size
        ? new Response('{}', { status: 200 })
        : new Response(null, { status: 308, headers: { Range: `bytes=0-${held - 1}` } })
    })

    jest.useFakeTimers()
    const first = StorageService.uploadWorkspaceMedia('ws-1', file, { signal: new AbortController().signal }).catch((e: unknown) => e)
    await jest.advanceTimersByTimeAsync(60_000)
    jest.useRealTimers()
    await expect(first).resolves.toBeInstanceOf(TypeError)
    expect(held).toBe(RESUMABLE_CHUNK_BYTES)

    // Retry: the connection is back.
    dropFrom = Infinity
    routes.length = 0
    const starts: number[] = []
    send.mockImplementation(async (_url: string, init: { headers: Record<string, string> }) => {
      const [, s, e] = /^bytes (\d+)-(\d+)\//.exec(init.headers['Content-Range'])!
      starts.push(Number(s))
      held = Number(e) + 1
      return held === size
        ? new Response('{}', { status: 200 })
        : new Response(null, { status: 308, headers: { Range: `bytes=0-${held - 1}` } })
    })
    await expect(StorageService.uploadWorkspaceMedia('ws-1', file)).resolves.toBe('https://cdn.example/clip.mp4')
    // No new session: the old one was asked where it stood, then finished.
    expect(routes).toEqual(['/api/media/upload-session'])
    expect(starts).toEqual([RESUMABLE_CHUNK_BYTES, RESUMABLE_CHUNK_BYTES * 2])

    // Retried again after the library write failed: complete, nothing sent.
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ complete: true }), { status: 200 }))
    send.mockClear()
    await expect(StorageService.uploadWorkspaceMedia('ws-1', file)).resolves.toBe('https://cdn.example/clip.mp4')
    expect(send).not.toHaveBeenCalled()

    // Registered: the next upload of the same file is a new session.
    StorageService.forgetResumableUpload(file)
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ mode: 'signed', uploadUrl: 'https://signed.example/put', publicUrl: 'x' }), { status: 200 }))
    send.mockImplementation(async () => new Response(null, { status: 200 }))
    await StorageService.uploadWorkspaceMedia('ws-1', file)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ resumable: true })
  })

  it('sends a small file through a session too, so it can resume (#3517)', async () => {
    const small = Object.assign(new Blob([new Uint8Array(300 * 1024)], { type: 'image/jpeg' }), { name: 'a.jpg' }) as File
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ mode: 'resumable', sessionUrl: SESSION, publicUrl: 'https://cdn.example/a.jpg' }), { status: 200 }))
    send.mockImplementation(async () => new Response('{}', { status: 200 }))
    await expect(StorageService.uploadWorkspaceMedia('ws-1', small, { onProgress: () => {} })).resolves.toBe('https://cdn.example/a.jpg')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ resumable: true })
    // One chunk: the whole file.
    expect(send).toHaveBeenCalledWith(SESSION, expect.objectContaining({ headers: { 'Content-Range': `bytes 0-${small.size - 1}/${small.size}` } }))
    StorageService.forgetResumableUpload(small)
  })

  it('keeps a logo as one signed PUT', async () => {
    const logo = Object.assign(new Blob([new Uint8Array(2048)], { type: 'image/png' }), { name: 'logo.png' }) as File
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ mode: 'signed', uploadUrl: 'https://signed.example/put', publicUrl: 'https://cdn.example/logo.png' }), { status: 200 }))
    await expect(StorageService.uploadWorkspaceLogo('ws-1', logo)).resolves.toBe('https://cdn.example/logo.png')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).resumable).toBeUndefined()
  })
})
