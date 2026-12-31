/**
 * The server half of queue import: each row through `ingestUrl` and
 * `createPosts`, the same doors as the rest of Antwork; a row fails alone.
 */

const ingestUrl = jest.fn()
const createPosts = jest.fn()
const listPinterestBoards = jest.fn()
const reportServerError = jest.fn(async () => {})
// The owner's plan window: Free's 30 days unless a test says paid (null).
let ownerWindowDays: number | null = 30

jest.mock('@/lib/media/ingest-url', () => ({ ingestUrl: (...a: unknown[]) => ingestUrl(...a) }))
jest.mock('@/lib/posts/create-posts', () => ({
  createPosts: (...a: unknown[]) => createPosts(...a),
}))
jest.mock('@/lib/posts/schedule-horizon', () => ({
  isBeyondWorkspaceHorizon: async (d: Date, _ws: string, _actor: string, now: Date) =>
    ownerWindowDays !== null && d.getTime() - now.getTime() > ownerWindowDays * 86_400_000,
}))
jest.mock('@/lib/platforms/pinterest/boards', () => ({ listPinterestBoards: (...a: unknown[]) => listPinterestBoards(...a) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: (...a: unknown[]) => reportServerError(...(a as [])) }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: () => ({ get: async () => ({ data: () => ({ accessToken: 'tok' }) }) }) }),
  }),
}))

import { importRows, readRowInput, type ImportRowInput } from '@/lib/posts/import/run'

const NOW = new Date('2026-11-07T12:00:00Z')
const row = (over: Partial<ImportRowInput> = {}): ImportRowInput => ({
  line: 2,
  text: 'hello',
  mediaUrls: [],
  scheduledFor: '2026-12-01T09:00:00.000Z',
  asDraft: false,
  targets: [{ accountId: 'x1', platform: 'x', options: {} }],
  ...over,
})

const queued = (refs: string[]) => ({
  posts: refs.map((ref) => ({ ref, accountId: ref, platform: 'x', status: 'queued', postId: `p-${ref}` })),
  queued: refs.map((ref) => ({ ref })),
})

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(NOW)
  ingestUrl.mockReset()
  createPosts.mockReset()
  listPinterestBoards.mockReset()
})
afterEach(() => jest.useRealTimers())

const run = (rows: ImportRowInput[]) =>
  importRows({ ownerId: 'u1', workspaceId: 'w1', rows })

describe('importRows', () => {
  it('fetches media into the library, then writes the row through createPosts', async () => {
    ingestUrl.mockResolvedValue({ ok: true, media: { url: 'https://storage/x.jpg' } })
    createPosts.mockResolvedValue(queued(['x1']))
    const [result] = await run([row({ mediaUrls: ['https://cdn.example.com/a.jpg'] })])
    expect(ingestUrl).toHaveBeenCalledWith({ workspaceId: 'w1', userId: 'u1', sourceUrl: 'https://cdn.example.com/a.jpg', savedVia: 'web' })
    expect(createPosts).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: 'u1',
        workspaceId: 'w1',
        entries: [{ ref: 'x1' }],
        content: { text: 'hello', mediaUrls: ['https://storage/x.jpg'] },
        isDraft: false,
        status: 'scheduled',
        requireResolvedAccount: true,
      })
    )
    expect(result).toMatchObject({ line: 2, status: 'created', posts: [{ accountId: 'x1', postId: 'p-x1' }] })
  })

  it('a media link that fails stops that row only', async () => {
    ingestUrl.mockResolvedValueOnce({ ok: false, failure: { code: 'not_a_file' } })
    createPosts.mockResolvedValue(queued(['x1']))
    const results = await run([row({ line: 2, mediaUrls: ['https://example.com/page'] }), row({ line: 3 })])
    expect(results[0]).toMatchObject({ status: 'failed', code: 'media_failed', mediaCode: 'not_a_file' })
    expect(results[1]).toMatchObject({ line: 3, status: 'created' })
    expect(createPosts).toHaveBeenCalledTimes(1)
  })

  it('maps Pinterest and YouTube options to the keys the publishers read, resolving the board by name', async () => {
    listPinterestBoards.mockResolvedValue([{ id: 'b9', name: 'Recipes' }])
    createPosts.mockResolvedValue(queued(['pin1', 'yt1']))
    await run([
      row({
        targets: [
          { accountId: 'pin1', platform: 'pinterest', options: { title: 'Soup', board: 'recipes', link: 'https://example.com/soup' } },
          { accountId: 'yt1', platform: 'youtube', options: { title: 'My video' } },
        ],
      }),
    ])
    expect(createPosts.mock.calls[0][0].entries).toEqual([
      { ref: 'pin1', platformMetadata: { pin1: { pinTitle: 'Soup', link: 'https://example.com/soup', boardId: 'b9' } } },
      { ref: 'yt1', platformMetadata: { yt1: { title: 'My video' } } },
    ])
  })

  it('an unknown board keeps the pin and says so', async () => {
    listPinterestBoards.mockResolvedValue([])
    createPosts.mockResolvedValue(queued(['pin1']))
    const [result] = await run([row({ targets: [{ accountId: 'pin1', platform: 'pinterest', options: { board: 'Nope' } }] })])
    expect(result).toMatchObject({ status: 'created', warnings: ['pinterest_board_not_found'] })
  })

  it('a paid plan imports a time months ahead as scheduled', async () => {
    ownerWindowDays = null
    try {
      createPosts.mockResolvedValue(queued(['x1']))
      const [far] = await run([row({ scheduledFor: '2027-06-01T09:00:00.000Z' })])
      expect(far).toMatchObject({ status: 'created' })
      expect(createPosts.mock.calls[0][0]).toMatchObject({ isDraft: false, status: 'scheduled' })
    } finally {
      ownerWindowDays = 30
    }
  })

  it('a time past the Free window is refused; a time already past becomes a draft', async () => {
    createPosts.mockResolvedValue(queued(['x1']))
    const [far] = await run([row({ scheduledFor: '2027-06-01T09:00:00.000Z' })])
    expect(far).toMatchObject({ status: 'failed', code: 'schedule_too_far' })
    await run([row({ scheduledFor: '2026-11-01T09:00:00.000Z' })])
    expect(createPosts.mock.calls[0][0]).toMatchObject({ isDraft: true, status: 'draft' })
  })

  it('reports what createPosts refused, and a partial write as partial', async () => {
    createPosts.mockResolvedValueOnce({ posts: [{ ref: 'x1', accountId: 'x1', status: 'rejected', error: 'Daily cap reached.' }], queued: [] })
    createPosts.mockResolvedValueOnce({
      posts: [
        { ref: 'x1', accountId: 'x1', status: 'queued', postId: 'p1' },
        { ref: 'ig1', accountId: 'ig1', status: 'rejected', error: 'Needs media.' },
      ],
      queued: [{ ref: 'x1' }],
    })
    const results = await run([
      row(),
      row({ line: 3, targets: [{ accountId: 'x1', platform: 'x', options: {} }, { accountId: 'ig1', platform: 'instagram', options: {} }] }),
    ])
    expect(results[0]).toMatchObject({ status: 'failed', code: 'refused', error: 'Daily cap reached.' })
    expect(results[1]).toMatchObject({ status: 'partial' })
  })

  it('a thrown row is reported and the batch goes on', async () => {
    createPosts.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(queued(['x1']))
    const results = await run([row(), row({ line: 3 })])
    expect(results.map((r) => r.status)).toEqual(['failed', 'created'])
    expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), 'api.workspace.import.row', expect.objectContaining({ line: 2 }))
  })
})

describe('readRowInput', () => {
  it('accepts a well-formed row and drops what it does not trust', () => {
    const read = readRowInput({
      ...row(),
      mediaUrls: ['https://a.example/x.jpg', 'file:///etc/passwd', 42],
      targets: [{ accountId: 'x1', platform: 'x', options: { publishType: 'reel', title: '  t  ' } }],
    })
    expect(read).toMatchObject({ mediaUrls: ['https://a.example/x.jpg'], targets: [{ options: { title: 't', publishType: undefined } }] })
  })

  it('refuses a malformed one', () => {
    expect(readRowInput(null)).toBeNull()
    expect(readRowInput({ ...row(), line: '2' })).toBeNull()
    expect(readRowInput({ ...row(), targets: [{ platform: 'x' }] })).toBeNull()
  })
})
