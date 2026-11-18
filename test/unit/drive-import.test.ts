/**
 * Files picked from Google Drive (`src/lib/media/drive-import.ts`): downloaded
 * once with the user's `drive.file` token, keyed on the Drive link so the AI's
 * later `add_media(url=<share link>)` reuses them, each failing alone.
 */
const ssrfSafeFetch = jest.fn()
jest.mock('@/lib/ssrf-safe-fetch', () => ({
  ssrfSafeFetch: (...args: unknown[]) => ssrfSafeFetch(...args),
  SsrfError: class SsrfError extends Error {},
}))
const findRecentIngest = jest.fn()
const storeFetchedMedia = jest.fn()
jest.mock('@/lib/media/ingest-url', () => ({
  URL_FETCH_MAX_BYTES: 50 * 1024 * 1024,
  findRecentIngest: (...args: unknown[]) => findRecentIngest(...args),
  storeFetchedMedia: (...args: unknown[]) => storeFetchedMedia(...args),
}))

import { importDriveFiles } from '@/lib/media/drive-import'

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345'
const answer = (status: number, body: unknown = {}) => ({
  status,
  ok: status === 200,
  headers: new Headers(),
  body: Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)),
  finalUrl: '',
})
const media = { mediaId: 'm1', url: 'https://store/x.png', type: 'image', mimeType: 'image/png', size: 4, durationSeconds: null }
const run = (fileIds = [ID]) => importDriveFiles({ workspaceId: 'ws', userId: 'u', accessToken: 'tok', fileIds })

beforeEach(() => {
  ssrfSafeFetch.mockReset()
  findRecentIngest.mockReset().mockResolvedValue(null)
  storeFetchedMedia.mockReset().mockResolvedValue({ ok: true, media, reused: false })
})

it('downloads with the token, never following a redirect, and keys the file on its Drive link', async () => {
  ssrfSafeFetch
    .mockResolvedValueOnce(answer(200, { name: 'poster.png', mimeType: 'image/png', size: '4' }))
    .mockResolvedValueOnce(answer(200, Buffer.from('png!')))
  expect(await run()).toEqual([{ fileId: ID, ok: true, media, reused: false }])
  for (const [url, opts] of ssrfSafeFetch.mock.calls) {
    expect(url).toMatch(/^https:\/\/www\.googleapis\.com\/drive\/v3\/files\//)
    expect(opts).toMatchObject({ headers: { Authorization: 'Bearer tok' }, maxRedirects: 0 })
  }
  expect(storeFetchedMedia).toHaveBeenCalledWith(
    expect.objectContaining({ nameHint: 'poster.png', sourceKey: `https://drive.google.com/file/d/${ID}/view` })
  )
})

it('answers a file stored in the last day without asking Google', async () => {
  findRecentIngest.mockResolvedValue(media)
  expect(await run()).toEqual([{ fileId: ID, ok: true, media, reused: true }])
  expect(ssrfSafeFetch).not.toHaveBeenCalled()
})

it('names an expired token and a file the token cannot read, and stops on an expired token', async () => {
  ssrfSafeFetch.mockResolvedValueOnce(answer(404))
  expect(await run()).toEqual([{ fileId: ID, ok: false, code: 'drive_not_granted' }])
  ssrfSafeFetch.mockReset().mockResolvedValue(answer(401))
  expect(await run([ID, `${ID}x`])).toEqual([{ fileId: ID, ok: false, code: 'drive_token_invalid' }])
})

it('refuses a Google Doc and a file over the cap before downloading', async () => {
  ssrfSafeFetch.mockResolvedValueOnce(answer(200, { name: 'Notes', mimeType: 'application/vnd.google-apps.document' }))
  expect((await run())[0]).toMatchObject({ ok: false, code: 'unsupported_type' })
  ssrfSafeFetch.mockReset().mockResolvedValueOnce(answer(200, { name: 'big.mp4', mimeType: 'video/mp4', size: String(60 * 1024 * 1024) }))
  expect((await run())[0]).toMatchObject({ ok: false, code: 'too_large' })
  expect(ssrfSafeFetch).toHaveBeenCalledTimes(1)
})

it('each file fails alone; a full storage stops the rest', async () => {
  ssrfSafeFetch.mockResolvedValue(answer(200, { name: 'a.png', mimeType: 'image/png', size: '4' }))
  storeFetchedMedia
    .mockResolvedValueOnce({ ok: false, failure: { code: 'unsupported_type' } })
    .mockResolvedValueOnce({ ok: true, media, reused: false })
    .mockResolvedValueOnce({ ok: false, failure: { code: 'storage_limit_reached' } })
  const results = await run([`${ID}1`, `${ID}2`, `${ID}3`, `${ID}4`])
  expect(results.map((r) => (r.ok ? 'ok' : r.code))).toEqual(['unsupported_type', 'ok', 'storage_limit_reached'])
})
