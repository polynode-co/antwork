/**
 * Deleting a post from the platform must survive the post leaving Firestore.
 *
 * `deletePostWithCascade` queues the platform delete, then (on a hard delete)
 * removes the document. The task handler read the platform post id from that
 * document, found it gone, and answered 200 "Post not found; skipping": the
 * user was told the delete was queued and the post stayed live. The task now
 * carries the id and account itself.
 *
 * A refused delete also answered 400, which Cloud Tasks retries: each failed
 * Instagram delete ran three times on 2026-10-12.
 */

import { POST } from '@/app/api/posts/delete/[platform]/route'
import { deleteFromLinkedIn } from '@/lib/platforms'

let postDoc: Record<string, unknown> | null
const update = jest.fn()
const accountGet = jest.fn(async () => ({ exists: true, id: 'acc-1', data: () => ({ platform: 'linkedin', accessToken: 't' }) }))

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: jest.fn((name: string) => ({
      doc: jest.fn(() =>
        name === 'posts'
          ? { get: async () => ({ exists: postDoc !== null, data: () => postDoc }), update }
          : { get: accountGet }
      ),
    })),
  })),
}))
jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => 'now' } }))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => 'tasks') }))
jest.mock('@/lib/platforms', () => ({
  deleteFromLinkedIn: jest.fn(),
  deleteFromX: jest.fn(),
  deleteFromYouTube: jest.fn(),
  deleteFromThreads: jest.fn(),
  deleteFromFacebook: jest.fn(),
  deleteFromInstagram: jest.fn(),
  deleteFromTikTok: jest.fn(),
  deleteFromPinterest: jest.fn(),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))

const run = (body: Record<string, unknown>) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  POST({ json: async () => body } as any, { params: Promise.resolve({ platform: 'linkedin' }) })

describe('POST /api/posts/delete/[platform]', () => {
  beforeEach(() => jest.clearAllMocks())

  it('deletes from the platform using the task payload when the post is already gone', async () => {
    postDoc = null

    const res = await run({ postId: 'p1', platformPostId: 'urn:li:share:1', accountId: 'acc-1' })

    expect(res.status).toBe(200)
    expect(deleteFromLinkedIn).toHaveBeenCalledWith(expect.objectContaining({ id: 'acc-1' }), 'urn:li:share:1')
    expect(update).not.toHaveBeenCalled()
  })

  it('still skips an old task that carries no target', async () => {
    postDoc = null

    const res = await run({ postId: 'p1' })

    expect(res.status).toBe(200)
    expect(deleteFromLinkedIn).not.toHaveBeenCalled()
  })

  it('records a refusal and answers 200 so Cloud Tasks does not retry it', async () => {
    postDoc = { accountId: 'acc-1', platformStatus: { linkedin: { status: 'success', postId: 'urn:li:share:2' } } }
    ;(deleteFromLinkedIn as jest.Mock).mockRejectedValueOnce(new Error('token expired'))

    const res = await run({ postId: 'p2' })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.status).toBe('failed')
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ 'platformDeletionError.linkedin': expect.anything() }))
  })
})
