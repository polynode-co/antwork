/**
 * The composer writes to post ids it loaded earlier, and those posts can be
 * deleted underneath it: its own send deletes the draft it replaced, and MCP
 * or another tab can delete it too. On prd that surfaced as FirebaseError
 * "Missing or insufficient permissions" under `compose.delete_draft`
 * (2026-10-16) and `compose.autosave_after_ai_update` (2026-10-21), because
 * every posts rule reads `resource.data` and a missing post has none.
 *
 * The rules side (a missing post reads as missing) is in
 * test/rules/firestore-rules.test.ts; this covers the client side.
 */

const docs = new Map<string, Record<string, unknown>>()
const updateDoc = jest.fn(async (ref: { id: string }, data: Record<string, unknown>) => {
  docs.set(ref.id, { ...docs.get(ref.id), ...data })
})

jest.mock('firebase/firestore', () => ({
  collection: jest.fn(),
  doc: jest.fn((_db: unknown, _col: string, id: string) => ({ id })),
  addDoc: jest.fn(),
  updateDoc: (ref: { id: string }, data: Record<string, unknown>) => updateDoc(ref, data),
  deleteField: jest.fn(),
  getDoc: jest.fn(async (ref: { id: string }) => ({
    exists: () => docs.has(ref.id),
    data: () => docs.get(ref.id),
  })),
  getDocs: jest.fn(),
  query: jest.fn(),
  where: jest.fn(),
  orderBy: jest.fn(),
  Timestamp: { now: () => ({ seconds: 1 }) },
  increment: jest.fn(),
  setDoc: jest.fn(),
}))
jest.mock('@/lib/firebase', () => ({
  db: {},
  auth: { currentUser: { getIdToken: async () => 'token' } },
}))
jest.mock('@/lib/analytics', () => ({ trackEvent: jest.fn() }))
jest.mock('@/lib/error-reporting', () => ({ reportHandledError: jest.fn() }))

import { DatabaseService } from '@/services/database-service'
import { ApiResponseError, classifyClientFailure } from '@/lib/client-failure'

beforeEach(() => {
  docs.clear()
  updateDoc.mockClear()
})

describe('updateDraftIfPresent', () => {
  it('skips a post that no longer exists instead of writing to it', async () => {
    const updated = await DatabaseService.updateDraftIfPresent('u1', 'ws1', 'gone', {})
    expect(updated).toBe(false)
    expect(updateDoc).not.toHaveBeenCalled()
  })

  it('updates an existing draft, keeping who created it', async () => {
    docs.set('p1', { status: 'draft', createdBy: 'u0', createdAt: { seconds: 0 } })
    const updated = await DatabaseService.updateDraftIfPresent('u1', 'ws1', 'p1', {})
    expect(updated).toBe(true)
    expect(updateDoc).toHaveBeenCalledWith(
      { id: 'p1' },
      expect.objectContaining({ status: 'draft', ownerId: 'u1', workspaceId: 'ws1', createdBy: 'u0' }),
    )
  })

  it('an explicit save to a vanished draft says so, without writing', async () => {
    await expect(
      DatabaseService.saveDraftPost('u1', 'ws1', {}, { updateDraftId: 'gone' }),
    ).rejects.toThrow('This draft no longer exists')
    expect(updateDoc).not.toHaveBeenCalled()
  })
})

describe('deleteScheduledPost', () => {
  const realFetch = global.fetch
  afterEach(() => {
    global.fetch = realFetch
  })

  it('treats an already-deleted post as done', async () => {
    global.fetch = jest.fn(async () => new Response('{"error":"Post not found"}', { status: 404 })) as typeof fetch
    await expect(DatabaseService.deleteScheduledPost('gone')).resolves.toBeUndefined()
  })

  it('throws a server refusal as an ApiResponseError, which does not file an $exception', async () => {
    global.fetch = jest.fn(async () => new Response('{"error":"Forbidden"}', { status: 403 })) as typeof fetch
    const error = await DatabaseService.deleteScheduledPost('p1').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiResponseError)
    expect(classifyClientFailure(error)).toEqual({ reason: 'api_403', report: false })
  })
})
