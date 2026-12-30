/**
 * Approving a video for YouTube on the web page: who may, what is copied, and
 * that one file is only ever taken once, whatever the old and the new way do
 * at the same time.
 */
import type { MemoryFirestore } from '../utils/memory-firestore'

jest.mock('@/lib/firebase-admin', () => {
  const { MemoryFirestore: Store } = jest.requireActual('../utils/memory-firestore')
  const store = new Store()
  const files = new Map<string, string>()
  const storage = { failDelete: false, onCopy: null as null | (() => Promise<void>) }
  const file = (name: string) => ({
    name,
    exists: async () => [files.has(name)],
    copy: async (to: { name: string }) => {
      await storage.onCopy?.()
      files.set(to.name, files.get(name)!)
    },
    delete: async () => {
      if (storage.failDelete) throw new Error('storage unavailable')
      files.delete(name)
    },
  })
  return {
    getAdminDb: () => store,
    adminDb: store,
    files,
    storage,
    getAdminStorage: () => ({
      bucket: () => ({
        name: 'bucket',
        file,
        getFiles: async ({ prefix }: { prefix: string }) => [[...files.keys()].filter((f) => f.startsWith(prefix)).map(file)],
      }),
    }),
  }
})
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
const sendToYouTube = jest.fn(async () => ({ postId: 'vid', publishedUrl: 'https://video.example/vid' }))
jest.mock('@/lib/platforms', () => ({
  ...jest.requireActual('@/lib/platforms'),
  publishToYouTube: (...args: unknown[]) => (sendToYouTube as jest.Mock)(...args),
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: async () => true }))
jest.mock('next/server', () => ({ ...jest.requireActual('next/server'), after: jest.fn() }))
jest.mock('@/lib/webhooks/emit', () => ({ emitPostEvent: jest.fn(async () => undefined), emitAccountEvent: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))

import { NextRequest } from 'next/server'
import { POST as publishPost } from '@/app/api/posts/publish/[platform]/route'
import { youtubeConsentVersion } from '@/lib/platforms/youtube/consent'
import { parseAnswers } from '@/lib/youtube-uploads/answers'
import { approveAgain, approveVideo, cancelUpload, moveUpload, PREPARING_TTL_MS } from '@/lib/youtube-uploads/approve'
import { reviewWorkspace } from '@/lib/youtube-uploads/approver'
import { eraseChannelUploads, eraseWorkspaceUploads, forgetApprover } from '@/lib/youtube-uploads/erase'
import { UploadOutcomeUnknown } from '@/lib/platforms/common/error-parser'
import { reviewChannels, reviewList } from '@/lib/youtube-uploads/list'
import { prepareVideo } from '@/lib/youtube-uploads/prepare'
import { loadSources } from '@/lib/youtube-uploads/sources'
import { fileIdOf, getUpload, heldByUpload } from '@/lib/youtube-uploads/store'
import { FROZEN_KEEP_MS, sweepYouTubeUploads } from '@/lib/youtube-uploads/sweep'
import type { UploadAnswers } from '@/lib/youtube-uploads/types'

const mock = jest.requireMock('@/lib/firebase-admin') as {
  getAdminDb: () => MemoryFirestore
  files: Map<string, string>
  storage: { failDelete: boolean; onCopy: null | (() => Promise<void>) }
}
const db = mock.getAdminDb()
const { files, storage } = mock

const link = (path: string, extra = '') => `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(path)}?alt=media${extra}`
const PATH = 'workspaces/ws/media/honey.mp4'
const COVER = 'workspaces/ws/media/cover.jpg'
const FILE = fileIdOf('ws', link(PATH))
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString()

const owner = { uid: 'owner', name: 'Marta Ruiz' }
const connector = { uid: 'connector', name: 'Leo' }
const editor = { uid: 'editor', name: 'Ana' }

const answers = (over: Partial<UploadAnswers> = {}): UploadAnswers => ({
  accountId: 'yt', title: 'Hot honey', description: 'From jar to slice', privacyStatus: 'public', madeForKids: false,
  containsSyntheticMedia: false, at: inDays(2), ...over,
})

async function approve(person = owner, over: Partial<UploadAnswers> = {}, version?: string) {
  const workspace = (await reviewWorkspace(person.uid, 'ws'))!
  const source = (await loadSources('ws')).find((s) => s.fileId === FILE)
  return approveVideo({ person, workspace, fileId: FILE, version: version ?? source?.version ?? 'none', answers: answers(over) })
}

const uploads = () => [...(db.data.get('youtube_uploads')?.entries() ?? [])]
const frozen = () => [...files.keys()].filter((f) => f.startsWith('youtube-uploads/'))
const seedPost = (id: string, over: Record<string, unknown>) =>
  db.seed('posts', id, { workspaceId: 'ws', platform: 'youtube', accountId: 'yt', status: 'draft', content: { text: 'Old way', mediaUrls: [link(PATH, '&token=abc')] }, ...over })

beforeEach(() => {
  db.data.clear()
  sendToYouTube.mockClear()
  files.clear()
  storage.failDelete = false
  storage.onCopy = null
  files.set(PATH, 'the video')
  files.set(COVER, 'the cover')
  db.seed('users', 'owner', {})
  db.seed('workspaces', 'ws', { ownerId: 'owner', isActive: true, members: ['connector', 'editor'] })
  db.seed('social_accounts', 'yt', { platform: 'youtube', workspaceId: 'ws', ownerId: 'owner', connectedBy: 'connector', isActive: true, tokenHealthStatus: 'healthy' })
  db.seed('media', 'm1', { workspaceId: 'ws', type: 'video', url: link(PATH), name: 'honey.mp4', title: 'Hot honey', description: 'From jar to slice', durationSeconds: 34 })
})

describe('approving', () => {
  it('copies the file and keeps exactly what was approved', async () => {
    const result = await approve(owner, { thumbnailUrl: link(COVER), tags: ['pizza'], categoryId: '22' })
    expect(result).toMatchObject({ ok: true, upload: { status: 'scheduled', approval: { by: 'owner', byName: 'Marta Ruiz' } } })
    const [[id, doc]] = uploads()
    expect(frozen().sort()).toEqual([expect.stringContaining(`youtube-uploads/ws/${id}/cover-`), `youtube-uploads/ws/${id}/video.mp4`])
    expect((doc.platformMetadata as Record<string, unknown>).yt).toMatchObject({
      title: 'Hot honey', description: 'From jar to slice', privacyStatus: 'public', madeForKids: false, containsSyntheticMedia: false,
      tags: ['pizza'], categoryId: '22', thumbnailUrl: expect.stringContaining('youtube-uploads'),
    })
    expect(db.read('media', 'm1')).not.toHaveProperty('youtube')
  })

  it('does not change when the library file or its text changes, or goes, afterwards', async () => {
    await approve()
    const before = JSON.stringify(uploads())
    db.seed('media', 'm1', { ...db.read('media', 'm1'), title: 'Something else', url: link('workspaces/ws/media/other.mp4') })
    db.data.get('media')!.delete('m1')
    files.delete(PATH)
    expect(JSON.stringify(uploads())).toBe(before)
    expect(frozen().map((f) => files.get(f))).toEqual(['the video'])
  })

  it('is for the owner and whoever connected the channel, nobody else', async () => {
    expect(await approve(editor)).toMatchObject({ ok: false, code: 'not_allowed' })
    expect(uploads()).toHaveLength(0)
    expect(frozen()).toHaveLength(0)
    expect(await reviewWorkspace('stranger', 'ws')).toBeNull()
    expect(await approve(connector)).toMatchObject({ ok: true })
  })

  it('needs a reviewer where the workspace requires approval: connecting the channel is not enough', async () => {
    db.seed('users', 'owner', { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'agency' })
    db.seed('workspaces', 'ws', { ...db.read('workspaces', 'ws'), settings: { requireApproval: true } })
    expect(await approve(connector)).toMatchObject({ ok: false, code: 'not_allowed' })
    expect((await reviewChannels('connector', (await reviewWorkspace('connector', 'ws'))!))[0]).toMatchObject({ mayApprove: false, needsReviewer: true })
    expect((await reviewChannels('editor', (await reviewWorkspace('editor', 'ws'))!))[0]).toMatchObject({ mayApprove: false, needsReviewer: false })

    const result = await approve()
    if (!result.ok) throw new Error(result.code)
    const again = { person: connector, workspace: (await reviewWorkspace('connector', 'ws'))!, upload: result.upload }
    expect(await approveAgain({ ...again, answers: answers({ title: 'Mine' }), keepCover: true })).toMatchObject({ code: 'not_allowed' })
    expect(await moveUpload({ ...again, at: null })).toMatchObject({ code: 'not_allowed' })

    // An admin is a reviewer. And without the plan's approvals the setting holds nothing.
    db.seed('workspaces', 'ws', { ...db.read('workspaces', 'ws'), memberRoles: { connector: 'admin' } })
    expect((await reviewWorkspace('connector', 'ws'))!.decides).toBe(true)
    db.seed('workspaces', 'ws', { ...db.read('workspaces', 'ws'), memberRoles: {} })
    db.seed('users', 'owner', {})
    expect((await reviewWorkspace('connector', 'ws'))!.decides).toBe(true)
  })

  it("never copies another workspace's file, whichever way its link got here", async () => {
    const theirs = link('workspaces/other/media/secret.mp4')
    files.set('workspaces/other/media/secret.mp4', 'secret')
    db.seed('media', 'm1', { ...db.read('media', 'm1'), url: theirs })
    const [source] = await loadSources('ws')
    const workspace = (await reviewWorkspace('owner', 'ws'))!
    expect(await approveVideo({ person: owner, workspace, fileId: source.fileId, version: source.version, answers: answers() })).toMatchObject({ code: 'gone' })
    expect(await prepareVideo(workspace, { accountId: 'yt', url: theirs, text: 'x', config: {}, at: null, replaces: [] })).toEqual({ ok: false, code: 'outside_library' })
    expect((await reviewList('ws', { limit: 25 })).videos).toEqual([])
    expect(frozen()).toEqual([])
  })

  it('is refused when the text changed while it was being reviewed, with the new text', async () => {
    const version = (await loadSources('ws'))[0].version
    db.seed('media', 'm1', { ...db.read('media', 'm1'), title: 'New title' })
    expect(await approve(owner, {}, version)).toMatchObject({ ok: false, code: 'changed', source: { title: 'New title' } })
    expect(uploads()).toHaveLength(0)
  })

  it('is refused when the file was deleted before the approval', async () => {
    const version = (await loadSources('ws'))[0].version
    db.data.get('media')!.delete('m1')
    expect(await approve(owner, {}, version)).toMatchObject({ ok: false, code: 'gone' })
    db.seed('media', 'm1', { workspaceId: 'ws', type: 'video', url: link(PATH), title: 'Hot honey', description: 'From jar to slice' })
    files.delete(PATH)
    expect(await approve()).toMatchObject({ ok: false, code: 'gone' })
    // Nothing is left holding the file.
    expect(db.read('youtube_queue_state', FILE)?.upload).toBeNull()
    expect(uploads()).toHaveLength(0)
  })

  it.each([
    ['a channel that needs reconnecting', { tokenHealthStatus: 'needs_reconnection' }, 'channel_not_connected'],
    ['a disconnected channel', { billingState: 'released', isActive: false }, 'channel_not_connected'],
    ['a channel of another workspace', { workspaceId: 'other' }, 'channel_not_connected'],
  ])('is refused for %s', async (_name, over, code) => {
    db.seed('social_accounts', 'yt', { ...db.read('social_accounts', 'yt'), ...over })
    expect(await approve()).toMatchObject({ ok: false, code })
  })

  it('is refused for a time that has passed and for a cover that is not a library file', async () => {
    expect(await approve(owner, { at: inDays(-1) })).toMatchObject({ code: 'time_passed' })
    expect(await approve(owner, { thumbnailUrl: link('workspaces/other/media/x.jpg') })).toMatchObject({ code: 'bad_cover' })
    expect(await approve(owner, { thumbnailUrl: link('youtube-uploads/other/u1/cover.jpg') })).toMatchObject({ code: 'bad_cover' })
  })

  it('needs every answer, and never fills one in', () => {
    const full = { ...answers() } as Record<string, unknown>
    expect(parseAnswers(full).ok).toBe(true)
    for (const field of ['containsSyntheticMedia', 'madeForKids', 'privacyStatus', 'title', 'accountId'] as const) {
      expect(parseAnswers({ ...full, [field]: undefined })).toEqual({ ok: false, field })
    }
    expect(parseAnswers({ ...full, containsSyntheticMedia: 'no' })).toEqual({ ok: false, field: 'containsSyntheticMedia' })
    expect(parseAnswers({ ...full, title: 'a'.repeat(101) })).toEqual({ ok: false, field: 'title' })
    expect(parseAnswers({ ...full, description: 'é'.repeat(2501) })).toEqual({ ok: false, field: 'description' })
    // Leaving the time out is not "now": now is said, with null.
    expect(parseAnswers({ ...full, at: undefined })).toEqual({ ok: false, field: 'at' })
    expect(parseAnswers({ ...full, at: null }).ok).toBe(true)
  })
})

describe('one file goes up once', () => {
  it('a double tap makes one upload', async () => {
    const [a, b] = await Promise.all([approve(), approve()])
    expect([a.ok, b.ok].sort()).toEqual([false, true])
    expect([a, b].find((r) => !r.ok)).toMatchObject({ code: 'already_approved', upload: { approval: { byName: 'Marta Ruiz' } } })
    expect(uploads()).toHaveLength(1)
    expect(frozen()).toHaveLength(1)
  })

  it('a second reviewer hears who approved it', async () => {
    await approve()
    expect(await approve(connector)).toMatchObject({ code: 'already_approved', upload: { approval: { byName: 'Marta Ruiz' } } })
  })

  it.each(['scheduled', 'published', 'pending_approval'])('is refused while a YouTube post with it is %s', async (status) => {
    seedPost('p1', { status })
    expect(await approve()).toMatchObject({ code: 'already_on_youtube' })
    expect(uploads()).toHaveLength(0)
  })

  it('is refused for a post whose upload was cut off, and allowed for a draft or a plain failure', async () => {
    seedPost('p1', { status: 'failed', publishClaims: { youtube: { token: 't' } } })
    expect(await approve()).toMatchObject({ code: 'already_on_youtube' })
    seedPost('p1', { status: 'failed' })
    seedPost('p2', { status: 'draft' })
    const version = (await loadSources('ws')).find((s) => s.fileId === FILE)!.version
    expect(await approve(owner, {}, version)).toMatchObject({ ok: true })
  })

  it('a post scheduled during the approval either stops it or is stopped by it', async () => {
    seedPost('p1', { status: 'draft' })
    storage.onCopy = async () => seedPost('p1', { status: 'scheduled' })
    expect(await approve()).toMatchObject({ ok: true })
    // The publish worker asks this right before it calls YouTube.
    expect(await heldByUpload('ws', 'yt', [link(PATH, '&token=abc')])).toBe(true)
  })

  const publish = (postId: string) =>
    publishPost(new NextRequest('http://localhost/api/posts/publish/youtube', { method: 'POST', body: JSON.stringify({ postId }) }), {
      params: Promise.resolve({ platform: 'youtube' }),
    })
  const seedApproved = (id: string, over: Record<string, unknown> = {}) => {
    seedPost(id, { status: 'scheduled', ownerId: 'owner', scheduledFor: new Date(), ...over })
    db.seed('posts', id, { ...db.read('posts', id), youtubeConsent: { versionHash: youtubeConsentVersion(db.read('posts', id)!) } })
  }

  it('the publish worker does not send a post whose file is approved on the page', async () => {
    seedPost('p1', { status: 'draft' })
    expect(await approve(owner, {}, (await loadSources('ws'))[0].version)).toMatchObject({ ok: true })
    seedApproved('p1')
    await publish('p1')
    expect(sendToYouTube).not.toHaveBeenCalled()
    expect(db.read('posts', 'p1')).toMatchObject({ status: 'failed', errorMessage: expect.stringContaining('already approved for this channel') })
  })

  it('the publish worker sends every other post as before', async () => {
    seedApproved('p1')
    await publish('p1')
    expect(sendToYouTube).toHaveBeenCalledTimes(1)
    expect(db.read('posts', 'p1')).toMatchObject({ status: 'published' })
    expect(await approve()).toMatchObject({ code: 'already_on_youtube' })
  })

  it('a post whose upload may have gone through keeps the file, is not retried, and can be sent again by its owner', async () => {
    seedApproved('p1')
    sendToYouTube.mockRejectedValueOnce(new UploadOutcomeUnknown())
    expect((await publish('p1')).status).toBeLessThan(300)
    expect(db.read('posts', 'p1')).toMatchObject({
      status: 'failed',
      platformStatus: { youtube: { actionableAdvice: expect.stringContaining('Check your YouTube channel') } },
    })
    expect(await approve()).toMatchObject({ code: 'already_on_youtube' })

    // The owner looked, and it is not there.
    db.seed('posts', 'p1', { ...db.read('posts', 'p1'), status: 'scheduled', platformStatus: {} })
    await publish('p1')
    expect(db.read('posts', 'p1')).toMatchObject({ status: 'published' })
  })

  it('holds the file for its own channel only, and lets it go on cancel', async () => {
    const result = await approve()
    if (!result.ok) throw new Error('not approved')
    expect(await heldByUpload('ws', 'yt', [link(PATH)])).toBe(true)
    expect(await heldByUpload('ws', 'other-channel', [link(PATH)])).toBe(false)
    const workspace = (await reviewWorkspace('owner', 'ws'))!
    expect(await cancelUpload(editor, workspace, result.upload)).toMatchObject({ code: 'not_allowed' })
    expect(await cancelUpload(owner, workspace, result.upload)).toEqual({ ok: true })
    expect(await heldByUpload('ws', 'yt', [link(PATH)])).toBe(false)
    expect(frozen()).toHaveLength(0)
    expect(await approve()).toMatchObject({ ok: true })
  })
})

describe('changing an approved video', () => {
  const approved = async () => {
    const result = await approve(owner, { thumbnailUrl: link(COVER) })
    if (!result.ok) throw new Error('not approved')
    return { upload: result.upload, workspace: (await reviewWorkspace('owner', 'ws'))! }
  }

  it('new text is a new approval, of the same copy', async () => {
    const { upload, workspace } = await approved()
    const result = await approveAgain({ person: connector, workspace, upload, answers: answers({ title: 'Better' }), keepCover: true })
    expect(result).toMatchObject({ ok: true, upload: { approval: { by: 'connector' }, content: upload.content } })
    const stored = (await getUpload('ws', upload.id))!
    expect(stored.platformMetadata.yt).toMatchObject({ title: 'Better', thumbnailUrl: upload.platformMetadata.yt.thumbnailUrl })
    expect(await approveAgain({ person: editor, workspace, upload, answers: answers(), keepCover: true })).toMatchObject({ code: 'not_allowed' })
  })

  it('a new time keeps the approval, and only an approver may set it', async () => {
    const { upload, workspace } = await approved()
    const at = inDays(5)
    expect(await moveUpload({ person: editor, workspace, upload, at })).toMatchObject({ code: 'not_allowed' })
    const moved = await moveUpload({ person: connector, workspace, upload, at })
    expect(moved).toMatchObject({ ok: true, upload: { approval: { by: 'owner' } } })
    if (moved.ok) expect(moved.upload.scheduledFor.toISOString()).toBe(at)
  })

  it('is too late once it is going up', async () => {
    const { upload, workspace } = await approved()
    await db.collection('youtube_uploads').doc(upload.id).update({ status: 'uploading' })
    expect(await approveAgain({ person: owner, workspace, upload, answers: answers(), keepCover: true })).toMatchObject({ code: 'too_late' })
    expect(await moveUpload({ person: owner, workspace, upload, at: inDays(3) })).toMatchObject({ code: 'too_late' })
    expect(await cancelUpload(owner, workspace, upload)).toMatchObject({ code: 'too_late' })
    expect(frozen()).toHaveLength(2)
  })
})

describe('clean-up', () => {
  const later = (ms: number) => new Date(Date.now() + ms)

  it('gives a video back when the approval died before its copy was made', async () => {
    storage.onCopy = async () => {
      throw new Error('killed')
    }
    await expect(approve()).rejects.toThrow('killed')
    expect(uploads()).toHaveLength(0)

    db.seed('youtube_uploads', 'dead', { workspaceId: 'ws', status: 'preparing', fileId: FILE, sweepAt: later(PREPARING_TTL_MS) })
    db.seed('youtube_queue_state', FILE, { workspaceId: 'ws', upload: { id: 'dead', accountId: 'yt' } })
    await sweepYouTubeUploads(later(PREPARING_TTL_MS + 1000))
    expect(uploads()).toHaveLength(0)
    expect(db.read('youtube_queue_state', FILE)?.upload).toBeNull()
  })

  it('finishes a cancel whose copy could not be deleted', async () => {
    const result = await approve()
    if (!result.ok) throw new Error('not approved')
    storage.failDelete = true
    await expect(cancelUpload(owner, (await reviewWorkspace('owner', 'ws'))!, result.upload)).rejects.toThrow()
    expect(await heldByUpload('ws', 'yt', [link(PATH)])).toBe(false)
    expect(await sweepYouTubeUploads(later(1000))).toEqual({ settled: 0, failed: 1 })
    storage.failDelete = false
    expect(await sweepYouTubeUploads(later(1000))).toEqual({ settled: 1, failed: 0 })
    expect(frozen()).toHaveLength(0)
    expect(uploads()).toHaveLength(0)
  })

  it('deletes a published video\'s copy after 30 days and keeps its record', async () => {
    const result = await approve()
    if (!result.ok) throw new Error('not approved')
    await db.collection('youtube_uploads').doc(result.upload.id).update({ status: 'published', sweepAt: later(FROZEN_KEEP_MS) })
    await sweepYouTubeUploads(later(FROZEN_KEEP_MS - 1000))
    expect(frozen()).toHaveLength(1)
    await sweepYouTubeUploads(later(FROZEN_KEEP_MS + 1000))
    expect(frozen()).toHaveLength(0)
    expect(uploads()[0][1]).toMatchObject({ status: 'published', sweepAt: null })
    expect(await heldByUpload('ws', 'yt', [link(PATH)])).toBe(true)
  })

  it('erases a channel: uploads and copies go, and a published file is not offered again', async () => {
    const result = await approve()
    if (!result.ok) throw new Error('not approved')
    await db.collection('youtube_uploads').doc(result.upload.id).update({ status: 'published' })
    await eraseChannelUploads('yt')
    expect(uploads()).toHaveLength(0)
    expect(frozen()).toHaveLength(0)
    expect(db.read('youtube_queue_state', FILE)).toMatchObject({ upload: null, mark: 'already_on_youtube' })
    expect(await approve()).toMatchObject({ code: 'already_on_youtube' })
  })

  it('erases a workspace, and a deleted person\'s name elsewhere', async () => {
    await approve(connector)
    await forgetApprover('connector')
    expect(JSON.stringify(uploads())).not.toContain('Leo')
    expect(uploads()[0][1].approval).toMatchObject({ by: 'deleted', byName: null })
    db.seed('youtube_reminders', 'ws', { workspaceId: 'ws', openedAt: new Date() })
    await eraseWorkspaceUploads('ws')
    expect(db.read('youtube_reminders', 'ws')).toBeUndefined()
    expect(uploads()).toHaveLength(0)
    expect(db.read('youtube_queue_state', FILE)).toBeUndefined()
    expect(frozen()).toHaveLength(0)
  })
})
