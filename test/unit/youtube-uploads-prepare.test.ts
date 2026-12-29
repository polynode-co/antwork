/** The composer hands its YouTube version to the YouTube page: what the review starts from, and what is refused. */
import type { MemoryFirestore } from '../utils/memory-firestore'

jest.mock('@/lib/firebase-admin', () => {
  const { MemoryFirestore: Store } = jest.requireActual('../utils/memory-firestore')
  const store = new Store()
  return { getAdminDb: () => store, canSignUrls: async () => false, getAdminStorage: () => ({ bucket: () => ({ name: 'bucket' }) }) }
})
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/services/cloud-tasks-service', () => ({ CloudTasksService: {} }))

import { accountsForYouTubePage, videoOf, withoutHandedOver } from '@/components/workspace/compose/youtube-handover'
import { draftOf } from '@/components/youtube/review-state'
import { reviewWorkspace } from '@/lib/youtube-uploads/approver'
import { reviewList } from '@/lib/youtube-uploads/list'
import { prepareVideo, type PrepareInput } from '@/lib/youtube-uploads/prepare'
import { fileIdOf } from '@/lib/youtube-uploads/store'

const db = (jest.requireMock('@/lib/firebase-admin') as { getAdminDb: () => MemoryFirestore }).getAdminDb()
const URL_A = `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent('workspaces/ws/media/a.mp4')}?alt=media`
const FILE = fileIdOf('ws', URL_A)
const AT = '2027-01-14T16:00:00.000Z'
const prepare = async (over: Partial<PrepareInput> = {}) =>
  prepareVideo((await reviewWorkspace('ana', 'ws'))!, { accountId: 'yt', url: URL_A, text: 'Hot honey\nOn every slice.', config: {}, at: AT, replaces: [], ...over })
const listed = async () => (await reviewList('ws', { limit: 25 })).videos
const youtubePost = (status: string, over: Record<string, unknown> = {}) =>
  db.seed('posts', 'p1', { workspaceId: 'ws', platform: 'youtube', status, accountId: 'yt', content: { text: 'x', mediaUrls: [URL_A] }, ...over })

beforeEach(() => {
  db.data.clear()
  db.seed('workspaces', 'ws', { ownerId: 'owner', isActive: true, members: ['ana'] })
  db.seed('social_accounts', 'yt', { platform: 'youtube', workspaceId: 'ws', isActive: true })
})

it('puts the composer\'s text, time, channel and settings on the list, ahead of the library\'s', async () => {
  db.seed('media', 'a', { workspaceId: 'ws', type: 'video', url: URL_A, title: 'Library title', suggestedAt: '2027-02-01T10:00:00.000Z' })
  expect(await prepare({ config: { privacyStatus: 'unlisted', madeForKids: false, containsSyntheticMedia: true, publishAt: AT } })).toEqual({ ok: true, fileId: FILE })
  const [video] = await listed()
  expect(video).toMatchObject({ title: 'Hot honey', description: 'Hot honey\nOn every slice.', suggestedAt: AT, accountId: 'yt', settings: { privacyStatus: 'unlisted', madeForKids: false } })
  // Answered on the page, for this video.
  expect(JSON.stringify(db.read('youtube_queue_state', FILE))).not.toContain('containsSyntheticMedia')
  expect(draftOf(video, null).synthetic).toBeNull()
})

it('keeps a file nothing else carries, and starts "Post now" with Now chosen', async () => {
  await prepare({ at: null })
  const [video] = await listed()
  expect(video).toMatchObject({ fileId: FILE, inLibrary: false, suggestedAt: null, now: true })
  expect(draftOf(video, null)).toMatchObject({ when: 'now', at: null })
})

it('goes with its library video when that is deleted', async () => {
  db.seed('media', 'a', { workspaceId: 'ws', type: 'video', url: URL_A })
  await prepare()
  await db.collection('media').doc('a').delete()
  expect(await listed()).toHaveLength(0)
})

it('brings back a video marked "Not for YouTube", and takes a second version of the text', async () => {
  db.seed('youtube_queue_state', FILE, { workspaceId: 'ws', mark: 'not_for_youtube' })
  await prepare()
  await prepare({ text: 'Second try' })
  expect((await listed()).map((v) => v.title)).toEqual(['Second try'])
})

describe('refuses, so a video never has two ways up', () => {
  it('one already approved', async () => {
    db.seed('youtube_queue_state', FILE, { workspaceId: 'ws', upload: { id: 'u', accountId: 'yt' } })
    expect(await prepare()).toEqual({ ok: false, code: 'already_approved' })
  })
  it.each(['scheduled', 'published', 'pending_approval'])('one a %s YouTube post holds', async (status) => {
    youtubePost(status)
    expect(await prepare()).toEqual({ ok: false, code: 'already_on_youtube' })
  })
  it('a scheduled post even when it says it replaces it', async () => {
    youtubePost('scheduled')
    expect(await prepare({ replaces: ['p1'] })).toMatchObject({ ok: false })
  })
  it('but not the waiting post it was written in', async () => {
    youtubePost('pending_approval')
    expect(await prepare({ replaces: ['p1'] })).toMatchObject({ ok: true })
  })
  it('a file outside our storage, and a channel of another workspace', async () => {
    expect(await prepare({ url: 'https://example.com/a.mp4' })).toEqual({ ok: false, code: 'outside_library' })
    db.seed('social_accounts', 'far', { platform: 'youtube', workspaceId: 'other', isActive: true })
    expect(await prepare({ accountId: 'far' })).toEqual({ ok: false, code: 'channel_not_connected' })
  })
})

describe('what the composer hands over', () => {
  const accounts = [{ id: 'yt', platform: 'youtube' as const }, { id: 'li', platform: 'linkedin' as const }]
  it('is its YouTube version, unless the page is off or that post is already scheduled', () => {
    const accountIds = ['li', 'yt']
    expect(accountsForYouTubePage({ enabled: true, accountIds, accounts })).toEqual(['yt'])
    expect(accountsForYouTubePage({ enabled: false, accountIds, accounts })).toEqual([])
    expect(accountsForYouTubePage({ enabled: true, accountIds, accounts, scheduledIn: ['yt'] })).toEqual([])
  })
  it('takes the video, and leaves the other saved versions to be sent in place', () => {
    expect(videoOf(['https://cdn/a.jpg', URL_A])).toBe(URL_A)
    const edit = { campaignId: 'c', postIdByAccount: { li: 'p1', yt: 'p2' } }
    expect(withoutHandedOver(edit, ['yt'])).toEqual({ campaignId: 'c', postIdByAccount: { li: 'p1' } })
    expect(withoutHandedOver({ campaignId: '', postIdByAccount: { yt: 'p2' } }, ['yt'])).toBeNull()
  })
})
