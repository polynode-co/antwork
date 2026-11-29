/**
 * #3041: a post that failed for good (`retryable: false`) and later went out
 * read as `trigger: scheduled`, as if Antwork had re-sent it on its own. Every
 * such case was a person, their AI, or the our-side retry cron re-queueing it
 * through `requeueFailedPost`, which named nobody.
 *
 * It now stamps the post `publishTrigger: 'retry'` and `retrySurface`, and the
 * two publish events carry both.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DocumentSnapshot } from 'firebase-admin/firestore'
import { retrySurfaceOf, type RetrySurface } from '@/lib/posts/retry-surface'

const commitPost = jest.fn()
jest.mock('@/lib/posts/commit-post', () => ({ commitPost: (...a: unknown[]) => commitPost(...a) }))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { delete: () => '__delete__' },
  Timestamp: { now: () => 'now' },
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { schedulePost: jest.fn(async () => 'task-2'), cancelScheduledPost: jest.fn() },
}))
jest.mock('@/lib/webhooks/emit', () => ({ emitPostEvent: jest.fn() }))

import { requeueFailedPost } from '@/lib/posts/retry-post'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

const failedPost = (extra: Record<string, unknown> = {}) =>
  ({
    id: 'post-1',
    data: () => ({ workspaceId: 'ws-1', ownerId: 'user-1', platform: 'youtube', status: 'failed', ...extra }),
    ref: { update: jest.fn() },
  }) as unknown as DocumentSnapshot

describe('requeueFailedPost', () => {
  beforeEach(() => commitPost.mockReset())

  it.each<RetrySurface>(['web', 'mcp', 'api', 'slack', 'internal_retry'])('stamps the post as a retry from %s', async (via) => {
    await requeueFailedPost(failedPost(), 'ws-1', 'internal_retry', via)
    expect(commitPost).toHaveBeenCalledTimes(1)
    expect(commitPost.mock.calls[0][0].fields).toMatchObject({ publishTrigger: 'retry', retrySurface: via })
  })

  // #3605: only Antwork's own retry of a post it held is spared the plan's post
  // limit; a person's Retry, from any surface, is counted as before.
  it.each<[RetrySurface, boolean]>([
    ['internal_retry', true],
    ['web', false],
    ['mcp', false],
    ['api', false],
    ['slack', false],
  ])('exempts a retry from %s from the post limit: %s', async (via, exempt) => {
    await requeueFailedPost(failedPost(), 'ws-1', 'internal_retry', via)
    expect(commitPost.mock.calls[0][0].exemptFromPlanQuota).toBe(exempt)
  })

  it('writes the stamp in the same commit as the transition, over whatever the post said before', async () => {
    await requeueFailedPost(failedPost({ publishTrigger: 'now', retrySurface: 'web' }), 'ws-1', 'web_retry', 'slack')
    expect(commitPost.mock.calls[0][0]).toMatchObject({
      postId: 'post-1',
      toStatus: 'scheduled',
      surface: 'web_retry',
      fields: { platformStatus: '__delete__', errorMessage: '__delete__', publishTrigger: 'retry', retrySurface: 'slack' },
    })
  })

  it('stamps a post that is then held for approval too: its later send is still the retry', async () => {
    commitPost.mockResolvedValue({ status: 'pending_approval' })
    const result = await requeueFailedPost(failedPost(), 'ws-1', 'internal_retry', 'mcp')
    expect(result.pendingApproval).toBe(true)
    expect(commitPost.mock.calls[0][0].fields).toMatchObject({ publishTrigger: 'retry', retrySurface: 'mcp' })
  })
})

describe('retry_surface on the publish events', () => {
  it('is the surface on a retry, and null on any send that is not one', () => {
    expect(retrySurfaceOf({ publishTrigger: 'retry', retrySurface: 'mcp' })).toBe('mcp')
    expect(retrySurfaceOf({ publishTrigger: 'retry', retrySurface: 'internal_retry' })).toBe('internal_retry')
    expect(retrySurfaceOf({ publishTrigger: 'scheduled' })).toBeNull()
    expect(retrySurfaceOf({ publishTrigger: 'now' })).toBeNull()
    expect(retrySurfaceOf({})).toBeNull()
    // A stamp left by an earlier retry does not ride along on a later send that is not a retry.
    expect(retrySurfaceOf({ publishTrigger: 'scheduled', retrySurface: 'web' })).toBeNull()
    // A retry with no surface recorded is said as such, not passed off as a plain send.
    expect(retrySurfaceOf({ publishTrigger: 'retry' })).toBe('unknown')
  })

  it('rides on post_published, post_publish_failed and tiktok_sent_to_app, beside the trigger', () => {
    const route = read('src/app/api/posts/publish/[platform]/route.ts')
    const carried = route.match(/trigger: post\.publishTrigger \?\? 'scheduled',\n(?:\s*\/\/[^\n]*\n)*\s*retry_surface: retrySurfaceOf\(post\),/g) ?? []
    expect(carried).toHaveLength(3)
    // Every place the route reports the trigger reports the surface with it.
    expect(route.match(/trigger: post\.publishTrigger/g)).toHaveLength(3)
  })
})

describe('every way a failed post is re-queued names itself', () => {
  it.each([
    ['src/app/api/posts/retry/route.ts', "'web_retry', 'web'"],
    ['src/app/api/internal/workspace/[workspaceId]/retry-post/route.ts', "'internal_retry', 'mcp'"],
    ['src/app/api/cron/retry-our-side-failures/route.ts', "'internal_retry', 'internal_retry'"],
    ['src/lib/slack/interactions.ts', "'slack', 'slack'"],
    ['src/lib/api-v1/send.ts', "'api_retry', 'api'"],
  ])('%s', (path, surfaces) => {
    const calls = read(path).match(/requeueFailedPost\([^)]*\)/g) ?? []
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain(surfaces)
  })

  it('and no other file calls it', () => {
    // A new caller has to pick a surface: the argument is required, and this
    // list is where to add it.
    const { execFileSync } = jest.requireActual('node:child_process') as typeof import('node:child_process')
    const out = execFileSync('grep', ['-rl', 'requeueFailedPost(', 'src'], { cwd: process.cwd(), encoding: 'utf8' })
    expect(out.trim().split('\n').sort()).toEqual([
      'src/app/api/cron/retry-our-side-failures/route.ts',
      'src/app/api/internal/workspace/[workspaceId]/retry-post/route.ts',
      'src/app/api/posts/retry/route.ts',
      'src/lib/api-v1/send.ts',
      'src/lib/posts/retry-post.ts',
      'src/lib/slack/interactions.ts',
    ])
  })
})
