/**
 * "Move to Ideas" (`src/lib/ideas/from-posts.ts`): drafts become ideas with
 * their text, media and links, each post answered alone, and a repeat of the
 * move never writes a second idea.
 */
import { Timestamp } from 'firebase-admin/firestore'

type Doc = Record<string, unknown>
const store: { posts: Map<string, Doc>; ideas: Map<string, Doc> } = { posts: new Map(), ideas: new Map() }

function snap(map: Map<string, Doc>, id: string) {
  const d = map.get(id)
  return { exists: d !== undefined, id, data: () => d }
}

const fakeDb = {
  collection: (name: 'posts' | 'ideas') => {
    const map = store[name]
    return {
      doc: (id: string) => ({ __map: map, id, get: async () => snap(map, id) }),
      where: () => ({
        where: () => ({
          count: () => ({ get: async () => ({ data: () => ({ count: [...store.ideas.values()].filter((i) => !i.convertedAt).length }) }) }),
        }),
      }),
    }
  },
  runTransaction: async <T,>(fn: (tx: unknown) => Promise<T>) =>
    fn({
      get: async (ref: { __map: Map<string, Doc>; id: string }) => snap(ref.__map, ref.id),
      create: (ref: { __map: Map<string, Doc>; id: string }, doc: Doc) => {
        if (ref.__map.has(ref.id)) throw new Error('ALREADY_EXISTS')
        ref.__map.set(ref.id, doc)
      },
    }),
}

const deletePost = jest.fn(async (postId: string) => {
  store.posts.delete(postId)
  return { postId, softDeleted: false, platformDeletionQueuedFor: [], platformDeletionUnsupported: [] }
})

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => fakeDb, adminDb: {} }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
jest.mock('@/lib/posts/create-posts', () => ({ createPosts: jest.fn() }))
jest.mock('@/lib/posts/delete-post', () => ({ deletePostWithCascade: (id: string) => deletePost(id) }))
jest.mock('@/lib/workspace-access', () => ({
  canInWorkspace: jest.fn(async () => true),
  isWorkspaceMember: jest.fn(async () => true),
  workspaceBillingOwner: jest.fn(async () => 'owner-1'),
}))

import { ideaFieldsFromPost, ideaIdForPost, movePostsToIdeas } from '@/lib/ideas/from-posts'
import { canInWorkspace } from '@/lib/workspace-access'

const WS = 'ws-1'
const draft = (over: Doc = {}): Doc => ({
  workspaceId: WS,
  status: 'draft',
  platform: 'instagram',
  accountId: 'acc-1',
  createdAt: Timestamp.fromMillis(Date.UTC(2026, 9, 1)),
  content: { text: 'Dough at 6am\nRecipe: https://nighthawk.pizza/dough', hashtags: ['pizza'], mediaUrls: ['https://cdn.example/oven.jpg'] },
  ...over,
})

beforeEach(() => {
  store.posts.clear()
  store.ideas.clear()
  deletePost.mockClear()
  ;(canInWorkspace as jest.Mock).mockResolvedValue(true)
})

describe('ideaFieldsFromPost', () => {
  it('keeps text with its hashtags, media and https links, and names the platform as the source', () => {
    expect(ideaFieldsFromPost(draft())).toEqual({
      notes: 'Dough at 6am\nRecipe: https://nighthawk.pizza/dough\n\n#pizza',
      links: ['https://nighthawk.pizza/dough'],
      mediaUrls: ['https://cdn.example/oven.jpg'],
      source: 'Instagram draft',
    })
  })
})

describe('movePostsToIdeas', () => {
  it('moves drafts, drops the account, deletes the draft, and keeps its age', async () => {
    store.posts.set('p1', draft())
    const r = await movePostsToIdeas('u1', WS, ['p1'], 'web')
    expect(r).toMatchObject({ ok: true, movedCount: 1, notMovedCount: 0, moved: [{ postId: 'p1', ideaId: 'post-p1' }] })
    const idea = store.ideas.get(ideaIdForPost('p1'))!
    expect(idea).toMatchObject({ workspaceId: WS, title: 'Dough at 6am', fromPostId: 'p1', convertedAt: null, ownerId: 'owner-1' })
    expect(idea).not.toHaveProperty('accountId')
    expect((idea.createdAt as Timestamp).toMillis()).toBe(Date.UTC(2026, 9, 1))
    expect(deletePost).toHaveBeenCalledWith('p1')
    expect(store.posts.has('p1')).toBe(false)
  })

  it('refuses scheduled, published and other-workspace posts one by one, and moves the rest', async () => {
    store.posts.set('d', draft())
    store.posts.set('s', draft({ status: 'scheduled' }))
    store.posts.set('x', draft({ workspaceId: 'other' }))
    const r = await movePostsToIdeas('u1', WS, ['d', 's', 'x', 'gone'], 'mcp')
    if (!r.ok) throw new Error('refused')
    expect(r.moved.map((m) => m.postId)).toEqual(['d'])
    expect(r.notMoved).toEqual([
      expect.objectContaining({ postId: 's', code: 'not_a_draft' }),
      expect.objectContaining({ postId: 'x', code: 'post_not_found' }),
      expect.objectContaining({ postId: 'gone', code: 'post_not_found' }),
    ])
    expect(store.posts.has('s')).toBe(true)
    expect(store.posts.has('x')).toBe(true)
  })

  it('is idempotent: a second move answers alreadyMoved and writes no second idea', async () => {
    store.posts.set('p1', draft())
    await movePostsToIdeas('u1', WS, ['p1'], 'web')
    const again = await movePostsToIdeas('u1', WS, ['p1'], 'web')
    expect(again).toMatchObject({ ok: true, moved: [{ postId: 'p1', alreadyMoved: true }] })
    expect(store.ideas.size).toBe(1)
  })

  it('finishes a half-done move (idea written, draft left) without a duplicate', async () => {
    store.posts.set('p1', draft())
    store.ideas.set('post-p1', { workspaceId: WS, convertedAt: null, title: 'old' })
    const r = await movePostsToIdeas('u1', WS, ['p1'], 'web')
    expect(r).toMatchObject({ ok: true, moved: [{ postId: 'p1', alreadyMoved: true }] })
    expect(store.ideas.get('post-p1')!.title).toBe('old')
    expect(store.posts.has('p1')).toBe(false)
  })

  it('refuses a role that cannot edit posts, and an empty or oversized batch', async () => {
    expect(await movePostsToIdeas('u1', WS, [], 'web')).toMatchObject({ ok: false, code: 'invalid_posts' })
    expect(await movePostsToIdeas('u1', WS, Array.from({ length: 51 }, (_, i) => `p${i}`), 'web')).toMatchObject({
      ok: false,
      code: 'invalid_posts',
    })
    ;(canInWorkspace as jest.Mock).mockResolvedValue(false)
    expect(await movePostsToIdeas('u1', WS, ['p1'], 'web')).toMatchObject({ ok: false, code: 'role_forbidden' })
  })

  it('a draft that cannot be deleted fails alone and leaves an idea a retry reuses', async () => {
    store.posts.set('a', draft())
    store.posts.set('b', draft())
    deletePost.mockImplementationOnce(async () => {
      throw new Error('cloud tasks down')
    })
    const r = await movePostsToIdeas('u1', WS, ['a', 'b'], 'web')
    expect(r).toMatchObject({ ok: true, movedCount: 1, notMoved: [{ postId: 'a', code: 'move_failed' }] })
    const retry = await movePostsToIdeas('u1', WS, ['a'], 'web')
    expect(retry).toMatchObject({ ok: true, moved: [{ postId: 'a', alreadyMoved: true }] })
    expect(store.ideas.size).toBe(2)
  })
})
