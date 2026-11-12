/**
 * The first comment is a paid-plan feature (2026-11-10, like comment replies):
 * a Free owner's draft keeps it and hears why it will not post, the publish
 * skips it with `paid_plan`, and the owner's plan is read once per request.
 */
const workspaces: Record<string, Record<string, unknown>> = {
  free: { ownerId: 'owner-free' },
  paid: { ownerId: 'owner-paid' },
}
const reads: string[] = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        get: async () => {
          reads.push(id)
          if (id === 'broken') throw new Error('unavailable')
          return { id, exists: id in workspaces, data: () => workspaces[id] }
        },
      }),
    }),
  }),
}))
jest.mock('@/lib/billing/analytics-access', () => ({
  ownerHasComments: async (ownerId: string | undefined) => ownerId !== 'owner-free',
}))

import { firstCommentPlanCheck } from '@/lib/comments/first-comment-plan'
import { FIRST_COMMENT_PAID_PLAN_NOTE } from '@/lib/platforms/common/first-comment'
import { readFileSync } from 'fs'
import { join } from 'path'

const withComment = { acc1: { firstComment: 'Link: https://example.com' } }

beforeEach(() => {
  reads.length = 0
})

describe('firstCommentPlanCheck', () => {
  it('notes a first comment set on Free, with the plan page', async () => {
    const notice = await firstCommentPlanCheck('free')(withComment, 'acc1')
    expect(notice?.firstCommentNote).toBe(FIRST_COMMENT_PAID_PLAN_NOTE)
    expect(notice?.upgradeUrl).toContain('/workspace/free/settings?section=billing&plan=pro&reason=comments')
    expect(notice?.upgradeUrl).toContain('ref=first_comment')
  })

  it('says nothing on a paid plan', async () => {
    expect(await firstCommentPlanCheck('paid')(withComment, 'acc1')).toBeNull()
  })

  it('reads nothing when no post has a first comment', async () => {
    const check = firstCommentPlanCheck('free')
    expect(await check({ acc1: { publishType: 'timeline' } }, 'acc1')).toBeNull()
    expect(await check(withComment, 'other-account')).toBeNull()
    expect(reads).toEqual([])
  })

  it("reads the owner's plan once per request", async () => {
    const check = firstCommentPlanCheck('free')
    await check(withComment, 'acc1')
    await check(withComment, 'acc1')
    expect(reads).toEqual(['free'])
  })

  it('fails open when the workspace cannot be read', async () => {
    expect(await firstCommentPlanCheck('broken')(withComment, 'acc1')).toBeNull()
  })
})

describe('the publish route', () => {
  const source = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')
  it("skips the first comment with paid_plan on the workspace owner's Free plan", () => {
    expect(source).toMatch(/!\(await ownerHasComments\(workspaceOwnerId\)\)\s*\?\s*\{ status: 'skipped', reason: 'paid_plan'/)
  })
})
