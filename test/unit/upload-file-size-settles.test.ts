/**
 * A real file is never declared empty (#3061).
 *
 * `/api/media/upload-url` refused files of 170 KB to 11 MB as `size_invalid`
 * while the failure reported a moment later carried their real size. Chrome
 * asks the disk on every read of `file.size` and answers 0 for a file it
 * cannot read yet, so the first look and the second disagreed. The upload now
 * waits for a size that holds, and a file that stays empty is refused by name.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

const verifyAuthAndSubscription = jest.fn()

jest.mock('@/lib/firebase', () => ({
  storage: {},
  auth: { currentUser: { getIdToken: async () => 'token' } },
}))
jest.mock('firebase/storage', () => ({
  ref: jest.fn(),
  uploadBytes: jest.fn(),
  getDownloadURL: jest.fn(),
  deleteObject: jest.fn(),
}))
jest.mock('@/lib/firebase-admin', () => ({
  initializeAdmin: jest.fn(),
  canSignUrls: jest.fn(async () => true),
  getAdminStorage: jest.fn(),
}))
jest.mock('@/lib/api-auth', () => ({
  verifyAuthAndSubscription: (...a: unknown[]) => verifyAuthAndSubscription(...(a as [])),
}))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async () => true) }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: jest.fn() }))
jest.mock('@/lib/media/storage-limit', () => ({ checkMediaStorage: jest.fn(), storageRefusalForWeb: jest.fn() }))

import { settledFileSize, UnreadableFileError, isUnreadableFileError } from '@/lib/media/readable-file'
import { classifyClientFailure } from '@/lib/client-failure'
import { StorageService } from '@/services/storage-service'
import { POST as uploadUrl } from '@/app/api/media/upload-url/route'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/** A file whose `size` answers each read from `reads`, then keeps the last one. */
function fileReading(reads: number[], name = 'clip.mp4', type = 'video/mp4'): File {
  let i = 0
  return {
    name,
    type,
    get size() {
      const value = reads[Math.min(i, reads.length - 1)]
      i += 1
      return value
    },
  } as unknown as File
}

const noSleep = async () => {}

describe('settledFileSize', () => {
  it('answers a readable file at once, without waiting', async () => {
    const sleep = jest.fn(noSleep)
    await expect(settledFileSize(fileReading([694764]), { sleep })).resolves.toBe(694764)
    expect(sleep).not.toHaveBeenCalled()
  })

  it('waits out a file that reads as empty at first', async () => {
    const sleep = jest.fn(noSleep)
    await expect(settledFileSize(fileReading([0, 0, 2020000, 2020000]), { sleep })).resolves.toBe(2020000)
    expect(sleep).toHaveBeenCalledTimes(3)
  })

  it('does not take a size that is still growing', async () => {
    await expect(settledFileSize(fileReading([0, 1000, 5000, 9000, 9000]), { sleep: noSleep })).resolves.toBe(9000)
  })

  it('refuses a file that stays empty, by name', async () => {
    const sleep = jest.fn(noSleep)
    const failure = settledFileSize(fileReading([0], 'empty.png'), { sleep, attempts: 4 })
    await expect(failure).rejects.toBeInstanceOf(UnreadableFileError)
    await expect(failure).rejects.toMatchObject({ code: 'file_unreadable', message: expect.stringContaining('empty.png') })
    expect(sleep).toHaveBeenCalledTimes(4)
  })

  it('treats a size that is not a positive number as empty', async () => {
    for (const bad of [Number.NaN, -1, undefined as unknown as number]) {
      await expect(settledFileSize(fileReading([bad]), { sleep: noSleep, attempts: 2 })).rejects.toBeInstanceOf(UnreadableFileError)
    }
  })

  it('gives the wait at most five seconds', async () => {
    const waited: number[] = []
    await settledFileSize(fileReading([0]), { sleep: async (ms) => void waited.push(ms) }).catch(() => {})
    expect(waited.reduce((a, b) => a + b, 0)).toBe(5000)
  })
})

describe('an unreadable file, as a failure', () => {
  it('is counted, not filed as an exception of ours', () => {
    expect(classifyClientFailure(new UnreadableFileError('a.png'))).toEqual({ reason: 'file_unreadable', report: false })
  })

  it('is recognised by name across a bundle chunk', () => {
    expect(isUnreadableFileError({ name: 'UnreadableFileError' })).toBe(true)
    expect(isUnreadableFileError(new Error('Upload failed (500)'))).toBe(false)
  })

  it('has its own words in the composer, in both languages', () => {
    expect(en.compose.editor.media.fileUnreadable).toContain('could not be read')
    expect(es.compose.editor.media.fileUnreadable).toContain('no se pudo leer')
    const canvas = readFileSync(join(process.cwd(), 'src/components/workspace/compose-canvas.tsx'), 'utf8')
    expect(canvas).toContain("tMedia('fileUnreadable', { count: failed.length })")
  })
})

describe('StorageService.uploadWorkspaceMedia', () => {
  const realFetch = global.fetch
  afterEach(() => {
    global.fetch = realFetch
    jest.useRealTimers()
  })

  it('declares the size the file settles on, never the empty first read', async () => {
    jest.useFakeTimers()
    const calls: Array<{ url: string; body?: unknown }> = []
    global.fetch = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body })
      if (String(url) === '/api/media/upload-url') {
        return new Response(JSON.stringify({ mode: 'signed', uploadUrl: 'https://storage.test/put', publicUrl: 'https://storage.test/clip.mp4' }), { status: 200 })
      }
      return new Response(null, { status: 200 })
    }) as unknown as typeof fetch

    const upload = StorageService.uploadWorkspaceMedia('ws-1', fileReading([0, 0, 694764, 694764]))
    await jest.advanceTimersByTimeAsync(1000)
    await expect(upload).resolves.toBe('https://storage.test/clip.mp4')

    expect(calls[0].url).toBe('/api/media/upload-url')
    expect(JSON.parse(calls[0].body as string)).toMatchObject({ workspaceId: 'ws-1', fileName: 'clip.mp4', size: 694764, kind: 'media' })
  })

  it('asks the server for nothing when the file cannot be read', async () => {
    jest.useFakeTimers()
    global.fetch = jest.fn() as unknown as typeof fetch
    const upload = StorageService.uploadWorkspaceMedia('ws-1', fileReading([0], 'gone.png', 'image/png'))
    const settled = expect(upload).rejects.toBeInstanceOf(UnreadableFileError)
    await jest.advanceTimersByTimeAsync(6000)
    await settled
    expect(global.fetch).not.toHaveBeenCalled()
  })
})

describe('POST /api/media/upload-url, refusing a size', () => {
  const authorize = (body: unknown) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    uploadUrl({ json: async () => body, headers: new Headers() } as any)
  const base = { workspaceId: 'ws-1', fileName: 'clip.png', contentType: 'image/png', kind: 'media' }

  beforeEach(() => verifyAuthAndSubscription.mockResolvedValue({ userId: 'user-1' }))

  it.each([
    [{ ...base, size: 0 }, 'received 0'],
    [{ ...base }, 'received none'],
    [{ ...base, size: null }, 'received none'],
    [{ ...base, size: '2048' }, 'received a string'],
  ])('says what it received: %j', async (body, said) => {
    const res = await authorize(body)
    expect(res.status).toBe(400)
    const answer = await res.json()
    expect(answer.code).toBe('size_invalid')
    expect(answer.error).toContain(said)
  })
})
