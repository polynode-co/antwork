/**
 * A public Google Drive folder link (`src/lib/media/drive-folder.ts`): its
 * media files' links in name order, at most 10; a folder not shared publicly
 * is `private_link`, one with no media `empty_folder`; no key, no listing.
 */
const ssrfSafeFetch = jest.fn()
jest.mock('@/lib/ssrf-safe-fetch', () => ({ ssrfSafeFetch: (...args: unknown[]) => ssrfSafeFetch(...args) }))

import { listPublicDriveFolder } from '@/lib/media/drive-folder'

const answer = (status: number, json: unknown) => ({ status, body: Buffer.from(JSON.stringify(json)) })
const folderOk = answer(200, { mimeType: 'application/vnd.google-apps.folder' })
const file = (id: string, name: string, mimeType = 'image/png') => ({ id, name, mimeType })

beforeEach(() => {
  ssrfSafeFetch.mockReset()
  process.env.GOOGLE_DRIVE_API_KEY = 'k'
})
afterAll(() => {
  delete process.env.GOOGLE_DRIVE_API_KEY
})

it('lists media only, in natural name order, across pages, never following a redirect', async () => {
  ssrfSafeFetch
    .mockResolvedValueOnce(folderOk)
    .mockResolvedValueOnce(
      answer(200, { files: [file('a10', 'slide 10'), file('doc', 'notes', 'application/vnd.google-apps.document')], nextPageToken: 't' })
    )
    .mockResolvedValueOnce(answer(200, { files: [file('a2', 'Slide 2'), file('v', 'clip', 'video/mp4')] }))
  const out = await listPublicDriveFolder('1AbCdEfGhIjKlMnOpQr')
  expect(out).toEqual({
    kind: 'listed',
    names: ['clip', 'Slide 2', 'slide 10'],
    links: ['v', 'a2', 'a10'].map((id) => `https://drive.google.com/file/d/${id}/view`),
    total: 3,
  })
  for (const [, opts] of ssrfSafeFetch.mock.calls) expect(opts).toMatchObject({ maxRedirects: 0 })
  expect(ssrfSafeFetch.mock.calls[2][0]).toContain('pageToken=t')
})

it('takes the first 10 and counts the rest', async () => {
  ssrfSafeFetch
    .mockResolvedValueOnce(folderOk)
    .mockResolvedValueOnce(answer(200, { files: Array.from({ length: 13 }, (_, i) => file(`f${i}`, `${i + 1}.png`)) }))
  const out = await listPublicDriveFolder('1AbCdEfGhIjKlMnOpQr')
  expect(out.kind === 'listed' && [out.links.length, out.total, out.names[9]]).toEqual([10, 13, '10.png'])
})

it('a private folder, an empty one, and no key', async () => {
  ssrfSafeFetch.mockResolvedValueOnce(answer(404, { error: {} }))
  expect(await listPublicDriveFolder('1AbCdEfGhIjKlMnOpQr')).toEqual({ kind: 'failure', code: 'private_link' })
  ssrfSafeFetch.mockReset().mockResolvedValueOnce(folderOk).mockResolvedValueOnce(answer(200, { files: [] }))
  expect(await listPublicDriveFolder('1AbCdEfGhIjKlMnOpQr')).toEqual({ kind: 'failure', code: 'empty_folder' })
  delete process.env.GOOGLE_DRIVE_API_KEY
  expect(await listPublicDriveFolder('1AbCdEfGhIjKlMnOpQr')).toEqual({ kind: 'disabled' })
})
