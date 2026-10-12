/**
 * PATCH /api/workspace/[id]/media — set or clear an image's alt text.
 *
 * Found by doc id (media library) or by URL (compose only knows URLs), scoped
 * to the workspace; capped at the storage limit; empty clears the field.
 */

const update = jest.fn()
const docs: Array<{ id: string; data: Record<string, unknown> }> = []

jest.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: () => '__delete__' } }))
jest.mock('@/lib/firebase-admin', () => ({
  adminDb: {
    collection: () => {
      const filters: Record<string, unknown> = {}
      const query = {
        where: (field: string, _op: string, value: unknown) => {
          filters[field] = value
          return query
        },
        limit: () => query,
        get: async () => ({
          docs: docs
            .filter((d) => d.data.workspaceId === filters.workspaceId && d.data.url === filters.url)
            .map((d) => ({ id: d.id, ref: { id: d.id, update }, data: () => d.data })),
        }),
        doc: (id: string) => ({
          get: async () => {
            const d = docs.find((x) => x.id === id)
            return { exists: !!d, ref: { id, update }, data: () => d?.data }
          },
        }),
      }
      return query
    },
  },
}))
jest.mock('@/lib/api-auth', () => ({ verifyAuthAndSubscription: async () => ({ userId: 'u1' }) }))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: async () => true }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(
    async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
      new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))

import { NextRequest } from 'next/server'
import { PATCH } from '@/app/api/workspace/[workspaceId]/media/route'

const URL_A = 'https://firebasestorage.googleapis.com/v0/b/b/o/a.jpg?alt=media'

function patch(body: unknown) {
  return PATCH(
    new NextRequest('http://localhost/api/workspace/ws1/media', { method: 'PATCH', body: JSON.stringify(body) }),
    { params: Promise.resolve({ workspaceId: 'ws1' }) }
  )
}

beforeEach(() => {
  update.mockReset()
  docs.length = 0
  docs.push({ id: 'm1', data: { workspaceId: 'ws1', url: URL_A } })
  docs.push({ id: 'm2', data: { workspaceId: 'other', url: 'https://x/b.jpg' } })
})

it('sets alt text found by URL, trimmed', async () => {
  const res = await patch({ url: URL_A, altText: '  A loaf  ' })
  expect(res.status).toBe(200)
  expect(update).toHaveBeenCalledWith({ altText: 'A loaf' })
})

it('clears it when empty', async () => {
  await patch({ mediaId: 'm1', altText: '' })
  expect(update).toHaveBeenCalledWith({ altText: '__delete__' })
})

it('refuses over the storage cap', async () => {
  const res = await patch({ mediaId: 'm1', altText: 'x'.repeat(1001) })
  expect(res.status).toBe(400)
  expect(update).not.toHaveBeenCalled()
})

it("will not touch another workspace's media", async () => {
  const res = await patch({ mediaId: 'm2', altText: 'nope' })
  expect(res.status).toBe(404)
  expect(update).not.toHaveBeenCalled()
})

it('answers 404 for a file that is not in the library', async () => {
  const res = await patch({ url: 'https://elsewhere/c.jpg', altText: 'x' })
  expect(res.status).toBe(404)
})
