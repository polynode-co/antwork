/**
 * Pinterest never fetches a video from a URL: `POST /v5/media` reserves an
 * upload and the bytes go to the S3 `upload_url` it returns. A publisher that
 * sends our own URL as `upload_url` and polls leaves the video at
 * `registered`, and the pin never publishes.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}), getAdminStorage: () => ({}) }))
jest.mock('@/lib/platforms/common/image-processor', () => ({ adaptAndUploadForPlatform: jest.fn() }))
jest.mock('@/lib/platforms/pinterest/token', () => ({ refreshPinterestToken: jest.fn(), getPinterestApiBaseUrl: () => 'https://api.pinterest.com' }))

import { uploadPinterestVideo } from '@/lib/platforms/pinterest/publisher'

const API = 'https://api.pinterest.com'
const video = { bytes: new Uint8Array([1, 2, 3]), contentType: 'video/mp4', fileName: 'clip.mp4' }
const fast = { waitMs: 50, pollMs: 1 }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('uploadPinterestVideo', () => {
  const fetchMock = jest.fn()
  beforeEach(() => {
    fetchMock.mockReset()
    global.fetch = fetchMock as unknown as typeof fetch
  })

  function register() {
    return json({ media_id: 'm1', upload_url: 'https://pinterest-media-upload.s3.amazonaws.com/', upload_parameters: { key: 'k', policy: 'p' } })
  }

  it('registers without a URL, uploads the bytes to S3, and waits through processing', async () => {
    fetchMock
      .mockResolvedValueOnce(register())
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json({ status: 'processing' }))
      .mockResolvedValueOnce(json({ status: 'succeeded' }))

    // A deadline far beyond the two polls, so a slow build machine cannot run it out.
    await expect(uploadPinterestVideo(API, 'tok', video, { waitMs: 10_000, pollMs: 1 })).resolves.toBe('m1')

    const [registerUrl, registerInit] = fetchMock.mock.calls[0]
    expect(registerUrl).toBe(`${API}/v5/media`)
    expect(JSON.parse(registerInit.body)).toEqual({ media_type: 'video' })

    const [uploadUrl, uploadInit] = fetchMock.mock.calls[1]
    expect(uploadUrl).toBe('https://pinterest-media-upload.s3.amazonaws.com/')
    const form = uploadInit.body as FormData
    expect([...form.keys()]).toEqual(['key', 'policy', 'file'])
    expect(uploadInit.headers).toBeUndefined() // no Authorization header to S3
  })

  it('reports an S3 rejection instead of polling for 20 minutes', async () => {
    fetchMock.mockResolvedValueOnce(register()).mockResolvedValueOnce(new Response('AccessDenied', { status: 403 }))
    await expect(uploadPinterestVideo(API, 'tok', video, fast)).rejects.toThrow('Pinterest video upload failed (403)')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('passes on Pinterest’s reason when processing fails', async () => {
    fetchMock
      .mockResolvedValueOnce(register())
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json({ status: 'failed', status_message: 'video too short' }))
    await expect(uploadPinterestVideo(API, 'tok', video, fast)).rejects.toThrow('video too short')
  })

  it('gives up at the deadline', async () => {
    fetchMock.mockResolvedValueOnce(register()).mockResolvedValueOnce(new Response(null, { status: 204 }))
    fetchMock.mockImplementation(async () => json({ status: 'processing' }))
    await expect(uploadPinterestVideo(API, 'tok', video, fast)).rejects.toThrow('still processing')
  })
})
