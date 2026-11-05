/**
 * Ids Firestore refuses rather than reports missing.
 *
 * An AI client passed the post id `__placeholder__` to `add_media`. Firestore
 * throws `3 INVALID_ARGUMENT` for a reserved id, so `attachMedia` answered with
 * a 500, for what is simply a post that does not exist.
 */

const get = jest.fn(async () => ({ exists: false, data: () => undefined }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ get }) }) }),
}))

import { readFileSync } from 'fs'
import { join } from 'path'
import { isDocumentId } from '@/lib/firestore-ids'
import { attachMedia } from '@/lib/posts/attach-media'

describe('isDocumentId', () => {
  it.each(['abc123', 'X7gD6xYzA1b2C3d4E5f6', '0123456789abcdef0123', '_leading', 'trailing__'])('accepts %s', (id) => {
    expect(isDocumentId(id)).toBe(true)
  })

  it.each(['', '__placeholder__', '____', '.', '..', 'a/b', 'x'.repeat(1501)])('refuses %j', (id) => {
    expect(isDocumentId(id)).toBe(false)
  })

  it('refuses anything that is not a string', () => {
    expect(isDocumentId(undefined)).toBe(false)
    expect(isDocumentId(42)).toBe(false)
  })
})

describe('attachMedia', () => {
  it('answers a reserved id as not found, without asking Firestore', async () => {
    const outcome = await attachMedia({
      postIds: ['__placeholder__'],
      urls: [],
      mode: 'append',
      actorId: 'uid-1',
      workspaceId: 'ws1',
    })
    expect(outcome.ok).toBe(true)
    if (outcome.ok) {
      expect(outcome.attached).toEqual([])
      expect(outcome.notAttached.map((n) => n.postId)).toEqual(['__placeholder__'])
    }
    expect(get).not.toHaveBeenCalled()
  })
})

describe('every caller-supplied post lookup checks the id first', () => {
  const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')
  it.each([
    'src/lib/posts/attach-media.ts',
    'src/lib/posts/agent-post-reads.ts',
    'src/lib/posts/delete-post.ts',
    'src/lib/api-v1/send.ts',
    'src/app/api/v1/posts/[postId]/route.ts',
    'src/app/api/v1/posts/[postId]/media/route.ts',
    'src/app/api/internal/workspace/[workspaceId]/update-post/route.ts',
  ])('%s', (file) => {
    expect(read(file)).toContain('isDocumentId(postId)')
  })
})

describe('every caller-supplied account lookup checks the id first', () => {
  // `__invalid__` as an account id made create_post a 500 (Grok Bot, 2026-11-04).
  const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')
  it.each(['src/lib/posts/draft-entries.ts', 'src/lib/platforms/common/fetch-platform-posts.ts'])('%s', (file) => {
    expect(read(file)).toContain('isDocumentId')
  })
})
