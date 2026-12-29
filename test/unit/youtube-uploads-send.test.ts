/**
 * Sending an approved video, against a small stand-in for YouTube's upload
 * API: whatever breaks, one approval makes at most one video, and a daily
 * limit moves the upload instead of failing it.
 */
import { Readable } from 'stream'
import type { MemoryFirestore } from '../utils/memory-firestore'

const webhooks: Record<string, jest.Mock> = {}
jest.mock('@/lib/firebase-admin', () => {
  const { MemoryFirestore: Store } = jest.requireActual('../utils/memory-firestore')
  const store = new Store()
  const files = new Map<string, Buffer>()
  const file = (name: string) => ({
    name,
    exists: async () => [files.has(name)],
    copy: async (to: { name: string }) => void files.set(to.name, files.get(name)!),
    delete: async () => void files.delete(name),
    download: async () => [files.get(name)!],
    getMetadata: async () => [{ size: files.get(name)!.length, contentType: name.endsWith('.jpg') ? 'image/jpeg' : 'video/mp4' }],
    createReadStream: ({ start, end }: { start: number; end: number }) => Readable.from([files.get(name)!.subarray(start, end + 1)]),
  })
  return {
    getAdminDb: () => store,
    adminDb: store,
    files,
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
jest.mock('@/lib/youtube-uploads/notify', () => ({ emailFailure: jest.fn(async () => true) }))
jest.mock('@/lib/webhooks/emit', () => new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : (webhooks[String(name)] ??= jest.fn(async () => undefined))) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { scheduleYouTubeUpload: jest.fn(async () => 'task'), cancelScheduledPost: jest.fn(async () => true) },
}))
jest.mock('@/lib/posts/daily-cap', () => ({ ...jest.requireActual('@/lib/posts/daily-cap'), countRecentPublishes: jest.fn(async () => 0) }))

/** YouTube: sessions that hold bytes, and the videos they became. */
const youtube = {
  sessions: new Map<string, { size: number; got: number; video: string | null; metadata: { snippet: { title: string } } }>(),
  opens: 0,
  /** Runs before each request; may throw (a cut connection) or answer in YouTube's place. */
  /** The video of a finished session, as YouTube describes it. */
  uploadStatus: 'uploaded',
  before: null as null | ((kind: 'open' | 'ask' | 'chunk', last: boolean) => Response | void),
  /** Runs once a chunk was stored; throwing loses the answer, not the bytes, and a promise that never ends is a dead worker. */
  after: null as null | ((last: boolean) => void | Promise<void>),
}
const videos = () => [...youtube.sessions.values()].filter((s) => s.video).map((s) => s.metadata.snippet.title)
jest.mock('@/lib/platforms/common/http1-fetch', () => ({
  http1Fetch: async (url: string, init: { headers: Record<string, string>; body?: string }) => {
    if (new URL(url).hostname === 'www.googleapis.com') {
      const instead = youtube.before?.('open', false)
      if (instead) return instead
      const id = `https://upload.example/${++youtube.opens}`
      youtube.sessions.set(id, { size: Number(init.headers['X-Upload-Content-Length']), got: 0, video: null, metadata: JSON.parse(init.body!) })
      return new Response('{}', { status: 200, headers: { Location: id } })
    }
    const session = youtube.sessions.get(url)
    const range = init.headers['Content-Range'].match(/bytes (\d+)-(\d+)\//)
    const last = Boolean(range && session && Number(range[2]) === session.size - 1)
    const instead = youtube.before?.(range ? 'chunk' : 'ask', last)
    if (instead) return instead
    if (!session) return new Response('gone', { status: 404 })
    if (range && !session.video) {
      session.got = Number(range[2]) + 1
      if (session.got === session.size) session.video = `video-${url.split('/').pop()}`
      await youtube.after?.(last)
    }
    if (session.video) return new Response(JSON.stringify({ id: session.video, status: { uploadStatus: youtube.uploadStatus } }), { status: 200 })
    return new Response(null, { status: 308, headers: session.got ? { Range: `bytes=0-${session.got - 1}` } : {} })
  },
}))

import { emailFailure } from '@/lib/youtube-uploads/notify'
import { approveAgain, approveVideo, moveUpload } from '@/lib/youtube-uploads/approve'
import { reviewWorkspace } from '@/lib/youtube-uploads/approver'
import { HOLD_MS, MAX_TURNS, sendUpload } from '@/lib/youtube-uploads/send'
import { loadSources } from '@/lib/youtube-uploads/sources'
import { fileIdOf, getUpload } from '@/lib/youtube-uploads/store'
import { sweepYouTubeUploads } from '@/lib/youtube-uploads/sweep'
import type { UploadAnswers } from '@/lib/youtube-uploads/types'
import { isUploadOutcomeUnknown } from '@/lib/platforms/common/error-parser'
import { publishToYouTube } from '@/lib/platforms/youtube/publisher'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { CHUNK_BYTES } from '@/lib/platforms/youtube/resumable-upload'
import { YOUTUBE_UPLOAD_ALLOWANCE, pacificDayKey } from '@/lib/posts/youtube-upload-allowance'
import { nextPacificMidnight } from '@/lib/posts/our-side-failure'
import { CloudTasksService } from '@/services/cloud-tasks-service'

const mock = jest.requireMock('@/lib/firebase-admin') as { getAdminDb: () => MemoryFirestore; files: Map<string, Buffer> }
const db = mock.getAdminDb()
const { files } = mock
const link = (path: string) => `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(path)}?alt=media`
const PATH = 'workspaces/ws/media/honey.mp4'
const FILE = fileIdOf('ws', link(PATH))
const person = { uid: 'owner', name: 'Marta Ruiz' }
const answers = (over: Partial<UploadAnswers> = {}): UploadAnswers => ({
  accountId: 'yt', title: 'Hot honey', description: 'From jar to slice', privacyStatus: 'unlisted', madeForKids: false, containsSyntheticMedia: true, at: null, ...over,
})
const minutes = (n: number) => new Date(Date.now() + n * 60_000)

async function approved(over: Partial<UploadAnswers> = {}) {
  const [source] = await loadSources('ws')
  const result = await approveVideo({ person, workspace: (await reviewWorkspace('owner', 'ws'))!, fileId: FILE, version: source.version, answers: answers(over) })
  if (!result.ok) throw new Error(result.code)
  return result.upload
}
const stored = async (id: string) => (await getUpload('ws', id))!
const send = async (id: string, now = new Date()) => sendUpload(id, (await stored(id)).scheduledFor.getTime(), now)
/** A connection that dies. */
const cut = () => {
  throw new Error('ECONNRESET')
}
const refuse = (status: number, reason: string, message = reason) =>
  new Response(JSON.stringify({ error: { code: status, message, errors: [{ reason, message }] } }), { status })

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined)
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  db.data.clear()
  files.clear()
  Object.assign(youtube, { sessions: new Map(), opens: 0, uploadStatus: 'uploaded', before: null, after: null })
  ;(CloudTasksService.scheduleYouTubeUpload as jest.Mock).mockClear()
  ;(emailFailure as jest.Mock).mockClear()
  files.set(PATH, Buffer.alloc(CHUNK_BYTES * 2 + 100, 1))
  db.seed('users', 'owner', {})
  db.seed('workspaces', 'ws', { ownerId: 'owner', isActive: true, members: [] })
  db.seed('social_accounts', 'yt', {
    platform: 'youtube', workspaceId: 'ws', ownerId: 'owner', connectedBy: 'owner', isActive: true, tokenHealthStatus: 'healthy', accessToken: 'at',
    expiresAt: new Date(Date.now() + 3_600_000),
  })
  db.seed('media', 'm1', { workspaceId: 'ws', type: 'video', url: link(PATH), title: 'Hot honey', description: 'From jar to slice', durationSeconds: 34 })
})
afterEach(() => {
  // Uploads from this page never reach a webhook, however they end.
  expect(Object.values(webhooks).flatMap((fn) => fn.mock.calls)).toEqual([])
  jest.restoreAllMocks()
})

it('sends the private copy with exactly the approved text and settings', async () => {
  const upload = await approved()
  // The library file and its text are gone by the time it goes up.
  files.delete(PATH)
  db.data.get('media')!.clear()
  expect(await send(upload.id)).toBe('sent')
  const [session] = youtube.sessions.values()
  expect(session.metadata).toMatchObject({
    snippet: { title: 'Hot honey', description: 'From jar to slice' },
    status: { privacyStatus: 'unlisted', selfDeclaredMadeForKids: false, containsSyntheticMedia: true },
  })
  expect(await stored(upload.id)).toMatchObject({ status: 'published', platformStatus: { youtube: { status: 'success', postId: 'video-1' } }, attempt: null })
  // Remembered for the next video, without the answer that is asked every time.
  expect(db.read('social_accounts', 'yt')?.postDefaults).toEqual({ privacyStatus: 'unlisted', madeForKids: false })
})

it('leaves an empty description empty', async () => {
  const upload = await approved({ description: '' })
  expect(await send(upload.id)).toBe('sent')
  expect([...youtube.sessions.values()][0].metadata.snippet).toMatchObject({ title: 'Hot honey', description: '' })
})

describe('one approval, at most one video', () => {
  it('when the queue delivers it twice, together or later', async () => {
    const upload = await approved()
    const at = upload.scheduledFor.getTime()
    expect((await Promise.all([sendUpload(upload.id, at), sendUpload(upload.id, at)])).sort()).toEqual(['busy', 'sent'])
    expect(await sendUpload(upload.id, at)).toBe('skipped')
    expect(videos()).toEqual(['Hot honey'])
  })

  it('when it breaks off half-way: the next turn carries on from there', async () => {
    const upload = await approved()
    let chunks = 0
    youtube.before = (kind) => {
      if (kind === 'chunk' && ++chunks === 2) cut()
      if (chunks >= 2) cut()
    }
    expect(await send(upload.id)).toBe('again')
    youtube.before = null
    expect(await send(upload.id)).toBe('sent')
    expect(youtube.opens).toBe(1)
    expect(videos()).toHaveLength(1)
  })

  it('when YouTube has the whole video and the answer is lost', async () => {
    const upload = await approved()
    let lost = false
    youtube.after = (last) => {
      if (last) {
        lost = true
        cut()
      }
    }
    youtube.before = () => {
      if (lost) cut()
    }
    expect(await send(upload.id)).toBe('again')
    youtube.before = youtube.after = null
    expect(await send(upload.id)).toBe('sent')
    expect(videos()).toHaveLength(1)
  })

  it('when the worker dies: nobody takes it for as long as the request could live, then the sweep does', async () => {
    const upload = await approved()
    // The instance is gone: nothing after this request runs.
    youtube.after = () => new Promise<void>(() => undefined)
    void send(upload.id)
    await new Promise((resolve) => setTimeout(resolve, 100))
    youtube.after = null
    const { attempt } = await stored(upload.id)
    await db.collection('youtube_uploads').doc(upload.id).update({ status: 'uploading', attempt: { ...attempt, heldUntil: minutes(20) }, sweepAt: minutes(20) })
    expect(await sendUpload(upload.id, null, minutes(10))).toBe('busy')
    ;(CloudTasksService.scheduleYouTubeUpload as jest.Mock).mockClear()
    await sweepYouTubeUploads(new Date(Date.now() + HOLD_MS + 60_000))
    expect(CloudTasksService.scheduleYouTubeUpload).toHaveBeenCalledWith(upload.id, upload.scheduledFor)
    expect(await sendUpload(upload.id, null, minutes(25))).toBe('sent')
    expect(youtube.opens).toBe(1)
  })

  it('when nobody can tell whether it went up: the owner is asked, and trying again asks YouTube first', async () => {
    const upload = await approved()
    let ending = false
    youtube.before = (_kind, last) => {
      if (last || ending) {
        ending = true
        cut()
      }
    }
    for (let turn = 1; turn < MAX_TURNS; turn++) expect(await send(upload.id)).toBe('again')
    expect(await send(upload.id)).toBe('failed')
    expect(await stored(upload.id)).toMatchObject({ status: 'failed', problem: 'check' })

    // It had gone through after all.
    const [session] = youtube.sessions.values()
    Object.assign(session, { got: session.size, video: 'video-1' })
    youtube.before = null
    const workspace = (await reviewWorkspace('owner', 'ws'))!
    const again = await approveAgain({ person, workspace, upload: await stored(upload.id), answers: answers({ title: 'New title' }), keepCover: true })
    expect(again.ok).toBe(true)
    expect(await send(upload.id)).toBe('sent')
    expect(youtube.opens).toBe(1)
    expect(videos()).toEqual(['Hot honey'])
  })

  it('when YouTube forgot the session after the last chunk, it is not sent again on its own', async () => {
    const upload = await approved()
    youtube.after = (last) => {
      if (last) {
        youtube.before = cut
        cut()
      }
    }
    expect(await send(upload.id)).toBe('again')
    youtube.before = youtube.after = null
    youtube.sessions.clear()
    expect(await send(upload.id)).toBe('failed')
    expect(await stored(upload.id)).toMatchObject({ problem: 'check' })
    expect(youtube.opens).toBe(1)

    // The owner looked at the channel and sends it again: it starts over.
    await moveUpload({ person, workspace: (await reviewWorkspace('owner', 'ws'))!, upload: await stored(upload.id), at: null })
    expect(await send(upload.id)).toBe('sent')
    expect(youtube.opens).toBe(2)
  })

  it('when it failed cleanly, new text goes up instead of the old', async () => {
    const upload = await approved()
    youtube.before = (kind) => (kind === 'open' ? refuse(400, 'invalidTitle') : undefined)
    expect(await send(upload.id)).toBe('failed')
    expect(await stored(upload.id)).toMatchObject({ problem: 'edit' })
    youtube.before = null
    const workspace = (await reviewWorkspace('owner', 'ws'))!
    await approveAgain({ person, workspace, upload: await stored(upload.id), answers: answers({ title: 'Fixed' }), keepCover: true })
    expect(await send(upload.id)).toBe('sent')
    expect(videos()).toEqual(['Fixed'])
  })
})

describe('an end that made no video does not count as one', () => {
  const again = async (id: string, over: Partial<UploadAnswers> = {}) =>
    approveAgain({ person, workspace: (await reviewWorkspace('owner', 'ws'))!, upload: await stored(id), answers: answers(over), keepCover: true })

  it('a video YouTube rejected is uploaded anew after an edit, not marked published', async () => {
    const upload = await approved()
    youtube.uploadStatus = 'rejected'
    expect(await send(upload.id)).toBe('failed')
    expect(await stored(upload.id)).toMatchObject({ problem: 'edit', attempt: null })
    youtube.uploadStatus = 'uploaded'
    await again(upload.id, { title: 'Fixed' })
    expect(await send(upload.id)).toBe('sent')
    expect(youtube.opens).toBe(2)
    expect(await stored(upload.id)).toMatchObject({ status: 'published', platformStatus: { youtube: { postId: 'video-2' } } })
  })

  it('also when the answer that said so was lost', async () => {
    const upload = await approved()
    let lost = false
    youtube.after = (last) => {
      lost = last
      if (last) cut()
    }
    youtube.before = () => {
      if (lost) cut()
    }
    for (let turn = 1; turn < MAX_TURNS; turn++) expect(await send(upload.id)).toBe('again')
    expect(await send(upload.id)).toBe('failed')
    await again(upload.id, { title: 'Fixed' })
    youtube.after = null
    // The first session's video was rejected; the new one is fine.
    youtube.before = (kind) => {
      youtube.uploadStatus = kind === 'ask' && youtube.sessions.size === 1 ? 'rejected' : 'uploaded'
    }
    expect(await send(upload.id)).toBe('sent')
    expect(await stored(upload.id)).toMatchObject({ platformStatus: { youtube: { postId: 'video-2' } } })
  })

  it('a last chunk YouTube refuses for good leaves nothing to ask: the next approval starts clean', async () => {
    const upload = await approved()
    youtube.before = (kind, last) => (kind === 'chunk' && last ? refuse(400, 'badRequest') : undefined)
    expect(await send(upload.id)).toBe('failed')
    expect(await stored(upload.id)).toMatchObject({ problem: 'edit', attempt: null })
    youtube.before = null
    await again(upload.id)
    expect(await send(upload.id)).toBe('sent')
  })

  it('a session that only refuses questions is asked about once, then started over', async () => {
    const upload = await approved()
    let ended = false
    youtube.after = (last) => {
      ended = last
      if (last) cut()
    }
    youtube.before = (kind) => (ended && kind === 'ask' ? refuse(400, 'badRequest') : undefined)
    expect(await send(upload.id)).toBe('failed')
    expect(await stored(upload.id)).toMatchObject({ problem: 'check' })
    // The owner looked: it is not there.
    youtube.after = null
    await again(upload.id)
    expect(await send(upload.id)).toBe('sent')
    expect(youtube.opens).toBe(2)
  })
})

describe('no second video', () => {
  it('when a limit answers instead of the session: it is still asked after the wait', async () => {
    const upload = await approved()
    youtube.after = (last) => {
      if (last) {
        youtube.before = cut
        cut()
      }
    }
    expect(await send(upload.id)).toBe('again')
    youtube.after = null
    youtube.before = () => refuse(403, 'quotaExceeded', 'The request cannot be completed because you have exceeded your quota.')
    expect(await send(upload.id)).toBe('moved')
    youtube.before = null
    expect(await send(upload.id, minutes(48 * 60))).toBe('sent')
    expect(youtube.opens).toBe(1)
  })

  it("when it breaks off at the end again after the owner's look: they are asked again", async () => {
    const upload = await approved()
    // The last chunk never arrives, and the session stays open.
    youtube.before = (_kind, last) => {
      if (last) youtube.before = cut
      if (last) cut()
    }
    for (let turn = 1; turn < MAX_TURNS; turn++) expect(await send(upload.id)).toBe('again')
    expect(await send(upload.id)).toBe('failed')
    expect(await stored(upload.id)).toMatchObject({ problem: 'check' })
    await moveUpload({ person, workspace: (await reviewWorkspace('owner', 'ws'))!, upload: await stored(upload.id), at: null })

    // This time it arrives, and the answer is lost.
    youtube.before = null
    youtube.after = (last) => {
      if (last) {
        youtube.before = cut
        cut()
      }
    }
    expect(await send(upload.id)).toBe('again')
    expect([...youtube.sessions.values()].map((s) => s.video)).toEqual(['video-1'])
    // Then YouTube forgets the session.
    youtube.before = youtube.after = null
    youtube.sessions.clear()
    expect(await send(upload.id)).toBe('failed')
    expect(await stored(upload.id)).toMatchObject({ problem: 'check' })
    expect(youtube.opens).toBe(1)
  })
})

it('gives up on an upload whose worker dies every time, and tells the owner', async () => {
  const upload = await approved()
  const dead = { token: 'dead', count: MAX_TURNS, heldUntil: minutes(-1), session: null, lastChunkSent: false }
  await db.collection('youtube_uploads').doc(upload.id).update({ status: 'uploading', attempt: dead })
  expect(await send(upload.id)).toBe('failed')
  expect(await stored(upload.id)).toMatchObject({ status: 'failed', problem: 'retry', sweepAt: null })
  expect(emailFailure).toHaveBeenCalledWith('ws', upload.id)
  expect(youtube.opens).toBe(0)
})

it('sends nothing while the page is switched off, and goes on once it is back', async () => {
  const upload = await approved()
  const before = process.env.YOUTUBE_PAGE_ENABLED
  try {
    process.env.YOUTUBE_PAGE_ENABLED = 'false'
    expect(await send(upload.id)).toBe('skipped')
    ;(CloudTasksService.scheduleYouTubeUpload as jest.Mock).mockClear()
    await sweepYouTubeUploads(minutes(60))
    expect(CloudTasksService.scheduleYouTubeUpload).not.toHaveBeenCalled()
    expect(await stored(upload.id)).toMatchObject({ status: 'scheduled', approval: { by: 'owner' } })
    expect(youtube.opens).toBe(0)

    process.env.YOUTUBE_PAGE_ENABLED = 'true'
    await sweepYouTubeUploads(minutes(121))
    expect(CloudTasksService.scheduleYouTubeUpload).toHaveBeenCalledWith(upload.id, upload.scheduledFor)
    expect(await send(upload.id)).toBe('sent')
  } finally {
    if (before === undefined) delete process.env.YOUTUBE_PAGE_ENABLED
    else process.env.YOUTUBE_PAGE_ENABLED = before
  }
})

describe('a post on the older path, whose next attempt is a new upload', () => {
  const post = { id: 'p1', workspaceId: 'ws', content: { text: 'Hot honey', mediaUrls: [link(PATH)] }, platformMetadata: {} } as unknown as ScheduledPost
  const publish = async () => publishToYouTube({ ...db.read('social_accounts', 'yt'), id: 'yt' } as unknown as SocialAccount, post)
  beforeEach(() => {
    // Its pauses between questions, without the waiting.
    const real = global.setTimeout
    jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => real(fn, 0)) as typeof setTimeout)
  })
  const loseTheAnswer = (questions: number) => {
    let asked = 0
    youtube.after = (last) => {
      if (last) {
        youtube.before = () => {
          if (++asked <= questions) cut()
        }
        cut()
      }
    }
  }

  it('finds the finished video when YouTube answers a little later', async () => {
    loseTheAnswer(4)
    expect(await publish()).toMatchObject({ postId: 'video-1' })
    expect(youtube.opens).toBe(1)
  })

  it('says nobody knows when YouTube never answers, instead of a failure to retry', async () => {
    loseTheAnswer(Infinity)
    expect(isUploadOutcomeUnknown(await publish().catch((e: unknown) => e))).toBe(true)
  })

  it('fails as before, to be retried, when YouTube is missing bytes', async () => {
    let asked = 0
    youtube.before = (kind, last) => {
      if (last || (kind === 'ask' && ++asked <= 3)) cut()
    }
    const error = await publish().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(isUploadOutcomeUnknown(error)).toBe(false)
  })
})

it('a task from before the time was changed does nothing', async () => {
  const upload = await approved({ at: minutes(60).toISOString() })
  await moveUpload({ person, workspace: (await reviewWorkspace('owner', 'ws'))!, upload, at: minutes(120).toISOString() })
  expect(await sendUpload(upload.id, upload.scheduledFor.getTime(), minutes(60))).toBe('skipped')
  expect(CloudTasksService.cancelScheduledPost).toHaveBeenCalledWith('task')
  expect(youtube.opens).toBe(0)
})

it('waits for the owner when the channel was disconnected after the approval', async () => {
  const upload = await approved()
  await db.collection('social_accounts').doc('yt').update({ isActive: false, billingState: 'released' })
  expect(await send(upload.id)).toBe('failed')
  expect(await stored(upload.id)).toMatchObject({ status: 'failed', problem: 'reconnect', approval: { by: 'owner' } })
  expect(emailFailure).toHaveBeenCalledWith('ws', upload.id)
  expect(youtube.opens).toBe(0)
})

describe('a daily limit moves the upload and keeps its approval', () => {
  const expectMoved = async (id: string, asked: Date, to: Date) => {
    const now = await stored(id)
    expect(now).toMatchObject({ status: 'scheduled', movedFrom: asked, approval: { by: 'owner' }, attempt: null })
    expect(Math.abs(now.scheduledFor.getTime() - to.getTime())).toBeLessThan(5000)
    expect(CloudTasksService.scheduleYouTubeUpload).toHaveBeenLastCalledWith(id, now.scheduledFor)
  }

  it("Antwork's shared allowance: to the reset", async () => {
    const upload = await approved()
    const { dailyLimit, paidReserve } = YOUTUBE_UPLOAD_ALLOWANCE
    db.seed('youtube_upload_counts', pacificDayKey(new Date()), { count: dailyLimit - paidReserve })
    expect(await send(upload.id)).toBe('moved')
    await expectMoved(upload.id, upload.scheduledFor, nextPacificMidnight(new Date()))
    expect(youtube.opens).toBe(0)
  })

  it("the channel's own limit: a day later", async () => {
    const upload = await approved()
    youtube.before = () => refuse(400, 'uploadLimitExceeded', 'The user has exceeded the number of videos they may upload.')
    expect(await send(upload.id)).toBe('moved')
    await expectMoved(upload.id, upload.scheduledFor, minutes(24 * 60))
    // It then goes up by itself.
    youtube.before = null
    expect(await send(upload.id, minutes(24 * 60 + 1))).toBe('sent')
  })

  it('stops after a week of waiting and says so', async () => {
    const upload = await approved()
    await db.collection('youtube_uploads').doc(upload.id).update({ movedFrom: minutes(-7 * 24 * 60) })
    youtube.before = () => refuse(403, 'quotaExceeded', 'The request cannot be completed because you have exceeded your quota.')
    expect(await send(upload.id)).toBe('failed')
    expect(await stored(upload.id)).toMatchObject({ problem: 'limit' })
    expect(emailFailure).toHaveBeenCalledWith('ws', upload.id)
  })
})
