/**
 * `buildWorkspacePerformance` rows carry the post's `goal`: MCP
 * `get_performance` and `GET /api/v1/analytics/performance` both showed it as
 * null for every post because the row never had it.
 */
const posts: Array<{ id: string; data: Record<string, unknown> }> = []

jest.mock('@/lib/firebase-admin', () => {
  const q = (name: string) => {
    const query: Record<string, unknown> = {}
    query.where = () => query
    query.orderBy = () => query
    query.limit = () => query
    query.get = async () => ({
      docs: (name === 'posts' ? posts : []).map((p) => ({ id: p.id, data: () => p.data })),
    })
    return query
  }
  const db = { collection: (name: string) => q(name) }
  return { getAdminDb: () => db, adminDb: db }
})

import { buildWorkspacePerformance } from '@/lib/metrics/performance'

const at = new Date('2026-10-20T09:00:00Z')
const ts = { toDate: () => at, toMillis: () => at.getTime() }

it('carries the goal on the row, and leaves it off when the post has none', async () => {
  posts.push(
    { id: 'p1', data: { workspaceId: 'ws', status: 'published', platform: 'linkedin', publishedAt: ts, goal: 'Educate', content: { text: 'a' } } },
    { id: 'p2', data: { workspaceId: 'ws', status: 'published', platform: 'linkedin', publishedAt: ts, goal: '', content: { text: 'b' } } },
  )
  const report = await buildWorkspacePerformance('ws', { from: new Date('2026-10-01'), to: new Date('2026-10-23') })
  const byId = Object.fromEntries(report.rows.map((r) => [r.postId, r]))
  expect(byId.p1.goal).toBe('Educate')
  expect(byId.p2.goal).toBeUndefined()
})
