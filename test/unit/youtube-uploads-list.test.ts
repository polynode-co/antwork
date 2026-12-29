/** What the YouTube page lists: one row per file, in time order, and what takes a row off. */
import type { MemoryFirestore } from '../utils/memory-firestore'

jest.mock('@/lib/firebase-admin', () => {
  const { MemoryFirestore: Store } = jest.requireActual('../utils/memory-firestore')
  const store = new Store()
  return {
    getAdminDb: () => store,
    canSignUrls: async () => false,
    getAdminStorage: () => ({ bucket: () => ({ name: 'bucket', file: () => ({ delete: async () => undefined }), getFiles: async () => [[]] }) }),
  }
})
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/services/cloud-tasks-service', () => ({ CloudTasksService: { cancelScheduledPost: jest.fn(async () => true) } }))

import { reviewWorkspace } from '@/lib/youtube-uploads/approver'
import { reviewChannels, reviewList, uploadLists } from '@/lib/youtube-uploads/list'
import { markFile } from '@/lib/youtube-uploads/mark'
import { fileIdOf } from '@/lib/youtube-uploads/store'

const db = (jest.requireMock('@/lib/firebase-admin') as { getAdminDb: () => MemoryFirestore }).getAdminDb()
const link = (name: string) => `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(`workspaces/ws/media/${name}.mp4`)}?alt=media`
const id = (name: string) => fileIdOf('ws', link(name))
const video = (name: string, over: Record<string, unknown> = {}) =>
  db.seed('media', name, { workspaceId: 'ws', type: 'video', url: link(name), name: `${name}.mp4`, title: name, uploadedAt: new Date('2026-12-01'), ...over })
const post = (name: string, platform: string, status: string, over: Record<string, unknown> = {}) =>
  db.seed('posts', `${name}-${platform}`, {
    workspaceId: 'ws', platform, status, accountId: platform, content: { text: `${name} text`, mediaUrls: [link(name)] }, createdAt: new Date('2026-12-02'), ...over,
  })
const upload = (doc: string, name: string, status: string, over: Record<string, unknown> = {}) => {
  db.seed('youtube_uploads', doc, {
    workspaceId: 'ws', accountId: 'yt', status, fileId: id(name), platformMetadata: { yt: { title: name } }, approval: { by: 'owner', byName: 'Marta', at: new Date('2026-12-03') },
    scheduledFor: new Date('2027-01-14T16:00:00Z'), sourceUrl: link(name), ...over,
  })
  db.seed('youtube_queue_state', id(name), { workspaceId: 'ws', mark: null, upload: { id: doc, accountId: 'yt' } })
}
const workspace = async (uid = 'owner') => (await reviewWorkspace(uid, 'ws'))!
const names = async (options = {}) => (await reviewList('ws', { limit: 25, ...options })).videos.map((v) => v.title)

beforeEach(() => {
  db.data.clear()
  db.seed('workspaces', 'ws', { ownerId: 'owner', isActive: true, members: ['ana'] })
  db.seed('social_accounts', 'yt', { platform: 'youtube', workspaceId: 'ws', accountName: 'Nighthawk Pizza', isActive: true, tokenHealthStatus: 'healthy', postDefaults: { privacyStatus: 'public', madeForKids: false } })
})

it('shows a file once, by time, with the ones without a time last', async () => {
  video('later', { suggestedAt: '2027-01-15T10:00:00.000Z' })
  video('untimed')
  video('sooner', { suggestedAt: '2027-01-14T10:00:00.000Z' })
  post('sooner', 'instagram', 'scheduled', { scheduledFor: new Date('2027-01-20') })
  post('sooner', 'tiktok', 'draft')
  const { videos, total } = await reviewList('ws', { limit: 25 })
  expect(videos.map((v) => v.title)).toEqual(['sooner', 'later', 'untimed'])
  expect(total).toBe(3)
  expect(videos[0].alsoOn.sort()).toEqual(['instagram', 'tiktok'])
})

it('takes the time of a post that is still coming, not of one that went out', async () => {
  post('coming', 'instagram', 'scheduled', { scheduledFor: new Date('2027-01-20') })
  post('gone', 'instagram', 'published', { scheduledFor: new Date('2026-06-01') })
  const { videos } = await reviewList('ws', { limit: 25 })
  expect(videos.map((v) => [v.title, v.suggestedAt])).toEqual([
    ['coming text', '2027-01-20T00:00:00.000Z'],
    ['gone text', null],
  ])
})

it('leaves out what is approved, on YouTube, marked, or outside our storage', async () => {
  for (const name of ['open', 'approved', 'sent', 'marked']) video(name)
  upload('u1', 'approved', 'scheduled')
  post('sent', 'youtube', 'published')
  db.seed('media', 'far', { workspaceId: 'ws', type: 'video', url: 'https://example.com/far.mp4', title: 'far' })
  expect(await markFile('ana', await workspace('ana'), id('marked'), 'not_for_youtube')).toEqual({ ok: true })
  expect(await names()).toEqual(['open'])
  expect((await reviewList('ws', { limit: 25 })).hidden).toBe(1)
  expect(await names({ hidden: true })).toEqual(['marked'])
  await markFile('ana', await workspace('ana'), id('marked'), null)
  expect((await names()).sort()).toEqual(['marked', 'open'])
})

it('gives as many as asked, and a linked video wherever it is', async () => {
  for (let i = 0; i < 9; i++) video(`v${i}`, { suggestedAt: `2027-01-0${i + 1}T10:00:00.000Z` })
  expect(await names({ limit: 3 })).toEqual(['v0', 'v1', 'v2'])
  expect(await names({ limit: 3, include: id('v4') })).toEqual(['v0', 'v1', 'v2', 'v3', 'v4'])
})

it('starts from a YouTube draft but never carries its "AI-made or altered"', async () => {
  post('honey', 'youtube', 'draft', { accountId: 'yt', platformMetadata: { yt: { title: 'Hot honey', privacyStatus: 'unlisted', containsSyntheticMedia: false } } })
  const [honey] = (await reviewList('ws', { limit: 25 })).videos
  expect(honey).toMatchObject({ title: 'Hot honey', settings: { privacyStatus: 'unlisted' }, alsoOn: [] })
  expect(JSON.stringify(honey)).not.toContain('containsSyntheticMedia')
})

it('sorts approved videos into tabs, and asks for a channel that was disconnected', async () => {
  upload('u1', 'a', 'uploading')
  upload('u2', 'b', 'scheduled')
  upload('u3', 'c', 'failed', { problem: 'retry' })
  upload('u4', 'd', 'published', { publishedAt: new Date(), platformStatus: { youtube: { status: 'success', postId: 'v', publishedUrl: 'https://youtu.be/v' } } })
  upload('u5', 'e', 'preparing')
  const channels = await reviewChannels('owner', await workspace())
  expect(channels).toMatchObject([{ id: 'yt', connected: true, mayApprove: true, defaults: { privacyStatus: 'public', madeForKids: false } }])
  expect((await reviewChannels('ana', await workspace('ana')))[0].mayApprove).toBe(false)
  const lists = await uploadLists('ws', channels, 25)
  const ids = (views: { id: string }[]) => views.map((v) => v.id)
  expect([ids(lists.scheduled), ids(lists.attention), ids(lists.published), lists.lastChannelId]).toEqual([['u1', 'u2'], ['u3'], ['u4'], 'yt'])

  await db.collection('social_accounts').doc('yt').update({ isActive: false })
  const without = await uploadLists('ws', await reviewChannels('owner', await workspace()), 25)
  expect(without.attention.map((u) => [u.id, u.problem])).toEqual([['u3', 'retry'], ['u2', 'reconnect']])
})

describe('the mark', () => {
  it('is refused for an approved file and for one of another workspace', async () => {
    video('a')
    upload('u1', 'a', 'scheduled')
    expect(await markFile('owner', await workspace(), id('a'), 'not_for_youtube')).toMatchObject({ code: 'already_approved' })
    expect(await markFile('owner', await workspace(), fileIdOf('other', link('a')), 'not_for_youtube')).toMatchObject({ code: 'gone' })
  })

  it('"It\'s on YouTube" ends an upload nobody could confirm, for an approver only', async () => {
    video('a')
    upload('u1', 'a', 'failed', { problem: 'check' })
    expect(await markFile('ana', await workspace('ana'), id('a'), 'already_on_youtube')).toMatchObject({ code: 'not_allowed' })
    expect(await markFile('owner', await workspace(), id('a'), 'already_on_youtube')).toEqual({ ok: true })
    expect(db.read('youtube_uploads', 'u1')).toBeUndefined()
    expect(await names()).toEqual([])
  })
})
