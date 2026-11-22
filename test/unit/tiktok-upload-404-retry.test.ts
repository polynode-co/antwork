/**
 * A TikTok upload URL that answers 404 (expired or already used) is retried
 * once with a fresh init; a second 404 fails with advice to publish again,
 * not the raw "TikTok video upload failed (404): null" (#3209).
 */
import { uploadWithFreshUrlOn404, type TikTokChunkUploadResult } from '@/lib/platforms/tiktok/upload-retry'
import { parsePlatformError, wasRecognised } from '@/lib/platforms'
import { failureKind } from '@/lib/posts/failure-kind'

const okResponse = { ok: true } as Response

function fakeInit() {
  let n = 0
  return jest.fn(async () => {
    n++
    return { uploadUrl: `https://upload.example/${n}`, publishId: `pub-${n}` }
  })
}

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => jest.restoreAllMocks())

describe('uploadWithFreshUrlOn404', () => {
  it('uploads once when the first URL works', async () => {
    const init = fakeInit()
    const upload = jest.fn(async (): Promise<TikTokChunkUploadResult> => ({ ok: true, response: okResponse }))
    const result = await uploadWithFreshUrlOn404(init, upload)
    expect(init).toHaveBeenCalledTimes(1)
    expect(result.publishId).toBe('pub-1')
  })

  it('re-inits and uploads to the fresh URL after a 404', async () => {
    const init = fakeInit()
    const upload = jest
      .fn<Promise<TikTokChunkUploadResult>, [string]>()
      .mockResolvedValueOnce({ ok: false, status: 404, errorText: 'null' })
      .mockResolvedValueOnce({ ok: true, response: okResponse })
    const result = await uploadWithFreshUrlOn404(init, upload)
    expect(init).toHaveBeenCalledTimes(2)
    expect(upload).toHaveBeenNthCalledWith(2, 'https://upload.example/2')
    expect(result).toMatchObject({ publishId: 'pub-2', response: okResponse })
  })

  it('fails after a second 404, and the failure is recognised with a publish-again advice', async () => {
    const init = fakeInit()
    const upload = jest.fn(async (): Promise<TikTokChunkUploadResult> => ({ ok: false, status: 404, errorText: 'null' }))
    const error = await uploadWithFreshUrlOn404(init, upload).catch((e: Error) => e)
    expect(init).toHaveBeenCalledTimes(2)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('TikTok video upload failed (404): no response body')

    const parsed = parsePlatformError(error, 'tiktok')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain('publish it again')
    expect(parsed.actionableAdvice).not.toContain('Settings')
    expect(failureKind('tiktok', parsed)).toBe('retry')
  })

  it('does not retry other statuses', async () => {
    const init = fakeInit()
    const upload = jest.fn(async (): Promise<TikTokChunkUploadResult> => ({ ok: false, status: 400, errorText: 'bad range' }))
    await expect(uploadWithFreshUrlOn404(init, upload)).rejects.toThrow('TikTok video upload failed (400): bad range')
    expect(init).toHaveBeenCalledTimes(1)
  })
})
