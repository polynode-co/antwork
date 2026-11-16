/**
 * Photos onto a saved idea from the chat (#2945): `attachMedia` takes an
 * idea's id where a post id goes, but only for the agent (`ideas: true`), since
 * ideas have no REST surface yet.
 */

type Doc = Record<string, unknown>

let ideas: Record<string, Doc>
const setIdeaMedia = jest.fn(async (_u: string, _w: string, ideaId: string, urls: string[], mode: string) => {
  const idea = ideas[ideaId]
  if (!idea) return null
  const current = (idea.mediaUrls as string[]) ?? []
  const mediaUrls = mode === 'append' ? [...current, ...urls.filter((u) => !current.includes(u))] : urls
  if (mediaUrls.length > 10) return { ok: false, code: 'invalid_idea', message: 'An idea keeps up to 10 media.' }
  idea.mediaUrls = mediaUrls
  return { ok: true, idea: { id: ideaId, mediaUrls } }
})

const db = {
  collection: (name: string) => {
    if (name !== 'posts') throw new Error(`unexpected collection ${name}`)
    return { doc: (id: string) => ({ get: async () => ({ exists: false, id, data: () => undefined }) }) }
  },
}

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => db) }))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { arrayUnion: jest.fn(), serverTimestamp: jest.fn() },
  Timestamp: { fromDate: (d: Date) => d },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/ideas/ideas', () => ({ setIdeaMedia: (...a: Parameters<typeof setIdeaMedia>) => setIdeaMedia(...a) }))

import { attachMedia } from '@/lib/posts/attach-media'

const A = 'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws1%2Fmedia%2Fa.jpg?alt=media'
const B = 'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws1%2Fmedia%2Fb.jpg?alt=media'
const base = { actorId: 'u1', workspaceId: 'ws1' }

beforeEach(() => {
  ideas = { idea1: { mediaUrls: [A] } }
  setIdeaMedia.mockClear()
})

it('adds the files to an idea, keeping what it had', async () => {
  const out = await attachMedia({ ...base, postIds: ['idea1'], urls: [A, B], mode: 'append', ideas: true })
  expect(out).toMatchObject({ ok: true, attached: ['idea1'], ideas: ['idea1'], notAttached: [] })
  expect(ideas.idea1.mediaUrls).toEqual([A, B])
})

it('sets the exact list with replace', async () => {
  await attachMedia({ ...base, postIds: ['idea1'], urls: [B], mode: 'replace', ideas: true })
  expect(ideas.idea1.mediaUrls).toEqual([B])
})

it("relays the idea's own refusal", async () => {
  const many = Array.from({ length: 11 }, (_, i) => `${B}&n=${i}`)
  const out = await attachMedia({ ...base, postIds: ['idea1'], urls: many, mode: 'replace', ideas: true })
  expect(out).toMatchObject({ ok: true, attached: [], notAttached: [{ postId: 'idea1', reason: 'idea_refused', refusal: { error: 'invalid_idea' } }] })
})

it('answers post_not_found for an id that is neither', async () => {
  const out = await attachMedia({ ...base, postIds: ['nope'], urls: [A], mode: 'append', ideas: true })
  expect(out).toMatchObject({ ok: true, notAttached: [{ postId: 'nope', reason: 'post_not_found' }] })
})

it('leaves ideas alone for the REST routes', async () => {
  const out = await attachMedia({ ...base, postIds: ['idea1'], urls: [B], mode: 'append' })
  expect(out).toMatchObject({ ok: true, notAttached: [{ postId: 'idea1', reason: 'post_not_found' }] })
  expect(setIdeaMedia).not.toHaveBeenCalled()
})
