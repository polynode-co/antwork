/**
 * `updatePost`: a new text on a scheduled post that keeps its time.
 *
 * That edit keeps the post's Cloud Task and never reaches `commitPost`, so
 * until 2026-11-19 nothing checked it for repeats: a scheduled X post could be
 * edited into a copy of another and go out as one. The engine now runs the
 * duplicate check (`assertNotDuplicate`) before the write, for the composer,
 * MCP `update_post` and `PATCH /api/v1/posts/{id}` alike, and a refusal leaves
 * the post as it was, still scheduled, its task untouched.
 *
 * The real `updatePost` over an in-memory Firestore; `assertNotDuplicate`
 * itself is `posting-guards.test.ts`'s.
 */

type Doc = Record<string, unknown>

const DELETE = { __delete: true }
let db: Record<string, Record<string, Doc>>

function apply(target: Doc, fields: Doc) {
  for (const [key, value] of Object.entries(fields)) {
    if (key.includes('.')) {
      const [head, ...rest] = key.split('.')
      const inner = { ...((target[head] as Doc | undefined) ?? {}) }
      apply(inner, { [rest.join('.')]: value })
      target[head] = inner
    } else if (value === DELETE) {
      delete target[key]
    } else {
      target[key] = value
    }
  }
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        id,
        get: async () => ({ id, exists: id in (db[name] ?? {}), data: () => db[name]?.[id] }),
        set: async (fields: Doc) => {
          db[name] ??= {}
          db[name][id] = { ...(db[name][id] ?? {}) }
          apply(db[name][id], fields)
        },
        update: async (fields: Doc) => {
          if (!db[name]?.[id]) throw new Error(`no ${name}/${id}`)
          apply(db[name][id], fields)
        },
      }),
    }),
  }),
}))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { delete: () => DELETE },
  Timestamp: { now: () => new Date(), fromDate: (d: Date) => d },
}))
jest.mock('@/lib/posts/posting-guards', () => ({
  ...jest.requireActual('@/lib/posts/posting-guards'),
  assertNotDuplicate: jest.fn(async () => undefined),
}))
jest.mock('@/lib/posts/schedule-post', () => ({ schedulePostById: jest.fn(async () => ({ cloudTaskName: 'tasks/new' })) }))
jest.mock('@/lib/posts/unschedule-post', () => ({ unschedulePostById: jest.fn(async () => undefined) }))
jest.mock('@/lib/posts/post-readiness', () => ({ assessPost: jest.fn(async () => ({ refusal: null })) }))
jest.mock('@/lib/posts/pinterest-board-gate', () => ({ pinterestBoardBlocker: jest.fn(async () => null) }))
jest.mock('@/lib/posts/schedule-horizon', () => ({ isBeyondOwnerHorizon: jest.fn(async () => false) }))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async () => true) }))

import { updatePost } from '@/lib/posts/update-post'
import { assertNotDuplicate, PostingGuardRefusal } from '@/lib/posts/posting-guards'
import { schedulePostById } from '@/lib/posts/schedule-post'

const duplicateCheck = assertNotDuplicate as jest.Mock
const schedule = schedulePostById as jest.Mock

const AT = new Date(Date.now() + 5 * 60 * 60 * 1000)
const OLD = 'Shipped a calendar view today that shows every account side by side'

function seed(over: Doc = {}) {
  db = {
    posts: {
      p1: {
        workspaceId: 'ws-1',
        ownerId: 'owner-1',
        status: 'scheduled',
        platform: 'x',
        accountId: 'acc-x',
        scheduledFor: AT,
        cloudTaskName: 'tasks/p1',
        content: { text: OLD, mediaUrls: [] },
        ...over,
      },
    },
  }
}

beforeEach(() => {
  jest.clearAllMocks()
})

describe('updatePost: a scheduled post whose text changes at its own time', () => {
  it.each(['web', 'mcp', 'api'] as const)('checks the new text for repeats on %s, the post itself left out', async (surface) => {
    seed()
    const outcome = await updatePost({ postId: 'p1', actorId: 'owner-1', content: { set: { text: 'New copy' } }, surface })
    expect(outcome).toMatchObject({ ok: true, committed: false })
    expect(duplicateCheck).toHaveBeenCalledWith({
      postId: 'p1',
      workspaceId: 'ws-1',
      accountId: 'acc-x',
      platform: 'x',
      text: 'New copy',
      deliverAt: AT,
    })
    expect((db.posts.p1.content as Doc).text).toBe('New copy')
    expect(db.posts.p1.cloudTaskName).toBe('tasks/p1')
    expect(schedule).not.toHaveBeenCalled()
  })

  it('a repeat is refused with duplicate_post, and the post stays exactly as it was, still scheduled', async () => {
    seed()
    const before = JSON.parse(JSON.stringify(db.posts.p1))
    duplicateCheck.mockRejectedValueOnce(new PostingGuardRefusal({ code: 'duplicate_post', platform: 'x', duplicateOf: 'p0' }))
    const outcome = await updatePost({
      postId: 'p1',
      actorId: 'owner-1',
      content: { replace: { text: 'A copy of p0', mediaUrls: [] } },
      surface: 'web',
    })
    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.refusal).toMatchObject({ kind: 'posting_guard', saved: false })
    expect(outcome.refusal.kind === 'posting_guard' && outcome.refusal.error.code).toBe('duplicate_post')
    expect(JSON.parse(JSON.stringify(db.posts.p1))).toEqual(before)
    expect(db.posts.p1.status).toBe('scheduled')
  })

  it('a new account is checked against that account', async () => {
    seed()
    await updatePost({ postId: 'p1', actorId: 'owner-1', account: { id: 'acc-t', platform: 'threads' }, surface: 'mcp' })
    expect(duplicateCheck).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'acc-t', platform: 'threads', text: OLD }))
  })

  it('an unchanged text is not checked again (a media or settings edit)', async () => {
    seed()
    await updatePost({ postId: 'p1', actorId: 'owner-1', content: { replace: { text: OLD, mediaUrls: ['https://x/y.png'] } }, surface: 'web' })
    expect(duplicateCheck).not.toHaveBeenCalled()
  })

  it('a draft is never checked: it commits to nothing', async () => {
    seed({ status: 'draft', cloudTaskName: undefined })
    await updatePost({ postId: 'p1', actorId: 'owner-1', content: { set: { text: 'New copy' } }, surface: 'mcp' })
    expect(duplicateCheck).not.toHaveBeenCalled()
  })

  it('a moved time with new text is checked at the new time, then commits again, where every guard runs', async () => {
    seed()
    const later = new Date(AT.getTime() + 60 * 60 * 1000)
    await updatePost({
      postId: 'p1',
      actorId: 'owner-1',
      content: { set: { text: 'New copy' } },
      scheduledFor: later,
      surface: 'web',
    })
    expect(duplicateCheck).toHaveBeenCalledWith(expect.objectContaining({ text: 'New copy', deliverAt: later }))
    expect(schedule).toHaveBeenCalled()
  })

  // #3682: the composer's Update sends the new time with the text. `commitPost`
  // refuses a repeat only after the field write, which used to leave the
  // repeated copy scheduled at the old time.
  it('a moved time with a repeated text is refused before anything is written', async () => {
    seed()
    const before = JSON.parse(JSON.stringify(db.posts.p1))
    duplicateCheck.mockRejectedValueOnce(new PostingGuardRefusal({ code: 'duplicate_post', platform: 'x', duplicateOf: 'p0' }))
    const outcome = await updatePost({
      postId: 'p1',
      actorId: 'owner-1',
      content: { set: { text: 'A copy of p0' } },
      scheduledFor: new Date(AT.getTime() + 24 * 60 * 60 * 1000),
      surface: 'web',
    })
    expect(outcome).toMatchObject({ ok: false, refusal: { kind: 'posting_guard', saved: false } })
    expect(JSON.parse(JSON.stringify(db.posts.p1))).toEqual(before)
    expect(schedule).not.toHaveBeenCalled()
  })

  it('a moved time alone is left to the commit guards', async () => {
    seed()
    await updatePost({ postId: 'p1', actorId: 'owner-1', scheduledFor: new Date(AT.getTime() + 60 * 60 * 1000), surface: 'mcp' })
    expect(duplicateCheck).not.toHaveBeenCalled()
    expect(schedule).toHaveBeenCalled()
  })
})
