import { readFileSync } from 'fs'
import { join } from 'path'
import {
  uploadAndRegisterComposeMedia,
  uploadTimeoutMs,
  composeMediaTypeFor,
} from '@/lib/media/compose-upload'
import { ApiResponseError, classifyClientFailure } from '@/lib/client-failure'
import { attachedMediaTypes } from '@/lib/media/attached-media'

/**
 * A Compose upload either lands, or says it did not.
 *
 * On 2026-09-17 a new user re-uploaded a video from Compose; the signed URL was
 * issued and nothing after it ever arrived — no media doc, no error, no toast.
 * The upload had no deadline and the register POST's response was never read.
 */

const file = (name: string, type: string, size = 1024) =>
  new File([new Uint8Array(Math.min(size, 16))], name, { type })

const okFetch = (async () =>
  new Response(JSON.stringify({ id: 'm1' }), { status: 200 })) as unknown as typeof fetch

describe('uploadTimeoutMs', () => {
  it('never drops below the floor for a small file', () => {
    expect(uploadTimeoutMs(10 * 1024)).toBe(90_000)
  })

  it('scales with size so a large video on a slow link is not cut off', () => {
    const oneGb = 1024 * 1024 * 1024
    // 128 KB/s: a bit over two hours for the largest file we accept.
    expect(uploadTimeoutMs(oneGb)).toBe(8_192_000)
  })
})

describe('uploadAndRegisterComposeMedia', () => {
  it('returns the hosted URL once both halves succeed', async () => {
    const fetchImpl = jest.fn(okFetch)
    const url = await uploadAndRegisterComposeMedia({
      workspaceId: 'w1',
      file: file('clip.mp4', 'video/mp4'),
      userId: 'u1',
      authToken: 'tok',
      durationSeconds: 12,
      upload: async () => 'https://storage.example/clip.mp4',
      fetchImpl,
    })
    expect(url).toBe('https://storage.example/clip.mp4')

    const [path, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(path).toBe('/api/workspace/w1/media')
    expect(JSON.parse(init.body as string)).toMatchObject({
      url: 'https://storage.example/clip.mp4',
      type: 'video',
      durationSeconds: 12,
      tags: ['compose'],
    })
  })

  it('refuses to report success when our API rejects the register', async () => {
    const refused = (async () =>
      new Response(JSON.stringify({ error: 'Not a member' }), { status: 403 })) as unknown as typeof fetch

    const attempt = uploadAndRegisterComposeMedia({
      workspaceId: 'w1',
      file: file('a.png', 'image/png'),
      userId: 'u1',
      authToken: 'tok',
      upload: async () => 'https://storage.example/a.png',
      fetchImpl: refused,
    })
    await expect(attempt).rejects.toBeInstanceOf(ApiResponseError)
    await expect(attempt).rejects.toMatchObject({ status: 403, serverMessage: 'Not a member' })
  })

  it('removes a file the library refused for the storage limit, and keeps the plan link', async () => {
    const full = (async () =>
      new Response(
        JSON.stringify({
          error: 'This file would take media storage past the 1 GB included in the Free plan.',
          code: 'storage_limit_reached',
          upgradeHref: '/billing?plan=builder&reason=storage_limit',
        }),
        { status: 402 }
      )) as unknown as typeof fetch
    const discard = jest.fn(async () => undefined)

    const attempt = uploadAndRegisterComposeMedia({
      workspaceId: 'w1',
      file: file('a.png', 'image/png'),
      userId: 'u1',
      authToken: 'tok',
      upload: async () => 'https://storage.example/a.png',
      fetchImpl: full,
      discard,
    })
    await expect(attempt).rejects.toMatchObject({
      status: 402,
      code: 'storage_limit_reached',
      body: expect.objectContaining({ upgradeHref: '/billing?plan=builder&reason=storage_limit' }),
    })
    expect(discard).toHaveBeenCalledWith('https://storage.example/a.png')
  })

  it('keeps a file refused for any other reason (the register may be retried)', async () => {
    const refused = (async () =>
      new Response(JSON.stringify({ error: 'Not a member' }), { status: 403 })) as unknown as typeof fetch
    const discard = jest.fn(async () => undefined)
    await expect(
      uploadAndRegisterComposeMedia({
        workspaceId: 'w1',
        file: file('a.png', 'image/png'),
        userId: 'u1',
        authToken: 'tok',
        upload: async () => 'https://storage.example/a.png',
        fetchImpl: refused,
        discard,
      })
    ).rejects.toBeInstanceOf(ApiResponseError)
    expect(discard).not.toHaveBeenCalled()
  })

  it('gives up on a stalled upload instead of waiting forever', async () => {
    const stalled = (_: string, __: File, signal: AbortSignal) =>
      new Promise<string>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason))
      })

    const attempt = uploadAndRegisterComposeMedia({
      workspaceId: 'w1',
      file: file('clip.mp4', 'video/mp4'),
      userId: 'u1',
      authToken: 'tok',
      upload: stalled,
      timeoutMs: 20,
      fetchImpl: okFetch,
    })
    await expect(attempt).rejects.toMatchObject({ name: 'TimeoutError' })
  })

  it('still times out on a browser without AbortSignal.timeout (#3290)', async () => {
    const original = AbortSignal.timeout
    Object.defineProperty(AbortSignal, 'timeout', { value: undefined, configurable: true, writable: true })
    try {
      const stalled = (_: string, __: File, signal: AbortSignal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason))
        })
      const attempt = uploadAndRegisterComposeMedia({
        workspaceId: 'w1',
        file: file('clip.mp4', 'video/mp4'),
        userId: 'u1',
        authToken: 'tok',
        upload: stalled,
        timeoutMs: 20,
        fetchImpl: okFetch,
      })
      await expect(attempt).rejects.toMatchObject({ name: 'TimeoutError' })
      expect(classifyClientFailure(await attempt.catch((e: unknown) => e)).report).toBe(false)
    } finally {
      Object.defineProperty(AbortSignal, 'timeout', { value: original, configurable: true, writable: true })
    }
  })

  it('omits durationSeconds when there is nothing to record', async () => {
    const fetchImpl = jest.fn(okFetch)
    await uploadAndRegisterComposeMedia({
      workspaceId: 'w1',
      file: file('a.png', 'image/png'),
      userId: 'u1',
      authToken: undefined,
      upload: async () => 'https://storage.example/a.png',
      fetchImpl,
    })
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(init.body as string)).not.toHaveProperty('durationSeconds')
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined()
  })
})

describe('how a failed upload is tiered', () => {
  it('counts a timeout as an outcome, not an $exception', () => {
    const timeout = new DOMException('signal timed out', 'TimeoutError')
    expect(classifyClientFailure(timeout).report).toBe(false)
  })

  it('counts a refusal from our own route as an outcome', () => {
    expect(classifyClientFailure(new ApiResponseError('no', 400)).report).toBe(false)
  })
})

describe('composeMediaTypeFor', () => {
  it.each([
    ['a.png', 'image/png', 'image'],
    ['a.mp4', 'video/mp4', 'video'],
    ['a.pdf', 'application/pdf', 'document'],
    ['a.PDF', '', 'document'],
    ['a.zip', 'application/zip', 'other'],
  ])('%s (%s) is %s', (name, type, expected) => {
    expect(composeMediaTypeFor({ name, type })).toBe(expected)
  })
})

describe('attachedMediaTypes', () => {
  it('reads the type out of an encoded Storage URL', () => {
    expect(
      attachedMediaTypes([
        'https://firebasestorage.googleapis.com/v0/b/x/o/workspaces%2Fw1%2Fmedia%2Fclip.mp4?alt=media&token=t',
        'https://storage.googleapis.com/b/workspaces/w1/media/photo.jpg',
        'https://storage.googleapis.com/b/workspaces/w1/media/deck.pdf',
      ])
    ).toEqual(['video', 'image', 'document'])
  })

  it('leaves out what it cannot classify rather than guessing', () => {
    expect(attachedMediaTypes(['https://example.com/blob', ''])).toEqual([])
  })
})

/**
 * The picker used to be handed `[]` for what the post already carried, so a
 * TikTok post with its one video could take a second in the picker.
 */
describe('compose wiring', () => {
  const canvas = readFileSync(
    join(process.cwd(), 'src/components/workspace/compose-canvas.tsx'),
    'utf8'
  )

  it('tells the picker what is already attached', () => {
    expect(canvas).not.toContain('existingMediaFiles={[]}')
    expect(canvas).toContain('attachedMediaTypes={attachedTypesForPicker}')
  })

  it('uploads through the guarded helper, not a bare StorageService call', () => {
    const codeLines = canvas
      .split('\n')
      .filter((line) => !line.trim().startsWith('//') && !line.trim().startsWith('*'))
      .join('\n')
    expect(codeLines).toContain('uploadAndRegisterComposeMedia(')
    expect(codeLines).not.toMatch(/await StorageService\.uploadWorkspaceMedia\(workspaceId, mediaFile\.file\)/)
  })
})
