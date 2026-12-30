/**
 * The first comment is a paid-plan feature (2026-11-10, like comment replies):
 * a Free owner's draft keeps it and hears why it will not post, the publish
 * skips it with `paid_plan`, and the owner's plan is read once per request.
 *
 * On a paid plan, an Instagram account whose recorded grant lacks the comment
 * permission would fail the comment with `missing_permission` once the post is
 * live (#3371): the draft, edit and schedule results say so first, with the
 * account's reconnect link.
 */
const workspaces: Record<string, Record<string, unknown>> = {
  free: { ownerId: 'owner-free' },
  paid: { ownerId: 'owner-paid' },
}
const accounts: Record<string, Record<string, unknown>> = {
  'ig-old': {
    workspaceId: 'paid',
    ownerId: 'owner-paid',
    platform: 'instagram',
    loginType: 'instagram_business_login',
    grantedPermissions: ['instagram_business_basic', 'instagram_business_content_publish'],
  },
  'ig-new': {
    workspaceId: 'paid',
    ownerId: 'owner-paid',
    platform: 'instagram',
    loginType: 'instagram_business_login',
    grantedPermissions: ['instagram_business_basic', 'instagram_business_content_publish', 'instagram_business_manage_comments'],
  },
  // Unified Login: its comment permission is not asked of everyone, so a reconnect cannot help (#3283).
  'ig-unified': {
    workspaceId: 'paid',
    ownerId: 'owner-paid',
    platform: 'instagram',
    loginType: 'unified_login',
    grantedPermissions: ['instagram_basic'],
  },
  'ig-elsewhere': {
    workspaceId: 'another',
    ownerId: 'owner-paid',
    platform: 'instagram',
    loginType: 'instagram_business_login',
    grantedPermissions: ['instagram_business_basic'],
  },
  yt: { workspaceId: 'paid', ownerId: 'owner-paid', platform: 'youtube' },
  'yt-review': { workspaceId: 'paid', ownerId: 'owner-review', platform: 'youtube' },
}
jest.mock('@/lib/socials/scope-review', () => ({
  inScopeReview: (userId: string | null | undefined) => userId === 'owner-review',
}))
const reads: string[] = []
const accountReads: string[] = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          if (name === 'social_accounts') {
            accountReads.push(id)
            return { id, exists: id in accounts, data: () => accounts[id] }
          }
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
jest.mock('@/lib/mcp-connect-token', () => ({
  mintConnectToken: (actorId: string, workspaceId: string) => `token-${actorId}-${workspaceId}`,
}))

import { firstCommentCheck } from '@/lib/comments/first-comment-plan'
import {
  firstCommentCommenter,
  firstCommentNeedsReconnect,
  firstCommentReconnectNote,
  firstCommentUnavailableNote,
} from '@/lib/comments/first-comment'
import { FIRST_COMMENT_PAID_PLAN_NOTE } from '@/lib/platforms/common/first-comment'
import type { SocialAccount } from '@/types/database'
import { readFileSync } from 'fs'
import { join } from 'path'

const withComment = { acc1: { firstComment: 'Link: https://example.com' } }
const commentOn = (accountId: string) => ({ [accountId]: { firstComment: 'Link in the comments: https://example.com' } })

beforeEach(() => {
  reads.length = 0
  accountReads.length = 0
})

describe('firstCommentCheck: the Free plan', () => {
  it('notes a first comment set on Free, with the plan page', async () => {
    const notice = await firstCommentCheck('free')(withComment, 'acc1')
    expect(notice?.firstCommentNote).toBe(FIRST_COMMENT_PAID_PLAN_NOTE)
    expect(notice && 'upgradeUrl' in notice ? notice.upgradeUrl : '').toContain('/workspace/free/settings?section=billing&plan=pro&reason=comments')
    expect(notice && 'upgradeUrl' in notice ? notice.upgradeUrl : '').toContain('ref=first_comment')
  })

  it('says nothing on a paid plan', async () => {
    expect(await firstCommentCheck('paid')(withComment, 'acc1')).toBeNull()
  })

  it('reads nothing when no post has a first comment', async () => {
    const check = firstCommentCheck('free')
    expect(await check({ acc1: { publishType: 'timeline' } }, 'acc1')).toBeNull()
    expect(await check(withComment, 'other-account')).toBeNull()
    expect(reads).toEqual([])
    expect(accountReads).toEqual([])
  })

  it("reads the owner's plan once per request", async () => {
    const check = firstCommentCheck('free')
    await check(withComment, 'acc1')
    await check(withComment, 'acc1')
    expect(reads).toEqual(['free'])
  })

  it('fails open when the workspace cannot be read', async () => {
    expect(await firstCommentCheck('broken')(withComment, 'acc1')).toBeNull()
  })
})

describe('firstCommentCheck: an account without the comment permission (#3371)', () => {
  it('notes it with a reconnect link signed for the person acting', async () => {
    const notice = await firstCommentCheck('paid', { actorId: 'member-1' })(commentOn('ig-old'), 'ig-old')
    expect(notice?.firstCommentNote).toBe(firstCommentReconnectNote('instagram'))
    expect(notice?.firstCommentNote).toContain('reconnectUrl')
    const url = new URL(notice && 'reconnectUrl' in notice ? notice.reconnectUrl : '')
    expect(url.pathname).toBe('/connect/instagram')
    expect(url.searchParams.get('reauthenticate')).toBe('true')
    expect(url.searchParams.get('accountId')).toBe('ig-old')
    expect(url.searchParams.get('workspaceId')).toBe('paid')
    expect(url.searchParams.get('userId')).toBe('member-1')
    expect(url.searchParams.get('mcpToken')).toBe('token-member-1-paid')
    // Never the Unified Login way: that one cannot grant the permission either.
    expect(url.searchParams.get('loginVia')).toBeNull()
  })

  it('links the Connections page without a person acting (the API)', async () => {
    const notice = await firstCommentCheck('paid')(commentOn('ig-old'), 'ig-old')
    expect(notice && 'reconnectUrl' in notice ? notice.reconnectUrl : '').toMatch(/\/workspace\/paid\/connections$/)
  })

  it('uses the account it is handed instead of reading it again', async () => {
    const notice = await firstCommentCheck('paid')(commentOn('ig-old'), 'ig-old', accounts['ig-old'] as never)
    expect(notice?.firstCommentNote).toBe(firstCommentReconnectNote('instagram'))
    expect(accountReads).toEqual([])
  })

  it('says nothing when the grant holds the permission', async () => {
    expect(await firstCommentCheck('paid', { actorId: 'member-1' })(commentOn('ig-new'), 'ig-new')).toBeNull()
  })

  it('offers no reconnect where one cannot help (Unified Login, #3283)', async () => {
    const notice = await firstCommentCheck('paid', { actorId: 'member-1' })(commentOn('ig-unified'), 'ig-unified')
    expect(Object.keys(notice ?? {})).toEqual(['firstCommentNote'])
    expect(notice?.firstCommentNote).toContain('in the Instagram app')
  })

  it("says nothing about an account outside the workspace, or one it cannot read", async () => {
    expect(await firstCommentCheck('paid')(commentOn('ig-elsewhere'), 'ig-elsewhere')).toBeNull()
    expect(await firstCommentCheck('paid')(commentOn('missing'), 'missing')).toBeNull()
  })

  it('says Free first: a reconnect there would post nothing either', async () => {
    const notice = await firstCommentCheck('free', { actorId: 'member-1' })(commentOn('ig-old'), 'ig-old', accounts['ig-old'] as never)
    expect(notice?.firstCommentNote).toBe(FIRST_COMMENT_PAID_PLAN_NOTE)
    expect(notice && 'reconnectUrl' in notice).toBe(false)
  })
})

describe('firstCommentCheck: an account Antwork cannot comment for yet (#493)', () => {
  it('says a YouTube first comment will not be posted, and where to add it', async () => {
    const notice = await firstCommentCheck('paid', { actorId: 'member-1' })(commentOn('yt'), 'yt')
    // No link: neither an upgrade nor a reconnect would post it.
    expect(Object.keys(notice ?? {})).toEqual(['firstCommentNote'])
    expect(notice?.firstCommentNote).toContain('will not be posted')
    expect(notice?.firstCommentNote).toContain('YouTube Studio')
  })

  it('says it on Free too, instead of an upgrade that would not post it', async () => {
    const notice = await firstCommentCheck('free')(commentOn('yt'), 'yt', accounts.yt as never)
    expect(Object.keys(notice ?? {})).toEqual(['firstCommentNote'])
    expect(notice?.firstCommentNote).toContain('YouTube Studio')
  })

  it('says nothing for a channel whose owner is asked for the comment permission', async () => {
    expect(await firstCommentCheck('paid')(commentOn('yt-review'), 'yt-review')).toBeNull()
  })

  it('agrees with what the publish does', async () => {
    for (const id of ['yt', 'yt-review', 'ig-old', 'ig-new', 'ig-unified']) {
      const account = accounts[id] as unknown as SocialAccount
      expect(firstCommentUnavailableNote(account.platform, account) !== null).toBe('skip' in firstCommentCommenter(account.platform, account))
    }
    // X takes no first comment at all: the settings check answers that.
    expect(firstCommentUnavailableNote('x', { accountType: 'personal' } as SocialAccount)).toBeNull()
  })
})

describe('firstCommentNeedsReconnect', () => {
  it('is the publish rule: what would fail with missing_permission', () => {
    expect(firstCommentNeedsReconnect('instagram', accounts['ig-old'] as unknown as SocialAccount)).toBe(true)
    expect(firstCommentNeedsReconnect('instagram', accounts['ig-new'] as unknown as SocialAccount)).toBe(false)
    expect(firstCommentNeedsReconnect('instagram', accounts['ig-unified'] as unknown as SocialAccount)).toBe(false)
    // No recorded grant: nothing is known before the publish.
    expect(firstCommentNeedsReconnect('instagram', { ownerId: 'owner-paid', loginType: 'instagram_business_login' } as SocialAccount)).toBe(false)
    expect(firstCommentNeedsReconnect('linkedin', { accountType: 'personal' } as SocialAccount)).toBe(false)
  })
})

describe('the routes', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

  it("skips the first comment with paid_plan on the workspace owner's Free plan", () => {
    const source = read('src/app/api/posts/publish/[platform]/route.ts')
    expect(source).toMatch(/!\(await ownerHasComments\(workspaceOwnerId\)\)\s*\?\s*\{ status: 'skipped', reason: 'paid_plan'/)
  })

  it('say it on create, update, schedule, publish and retry, MCP and API', () => {
    expect(read('src/app/api/internal/workspace/[workspaceId]/publish-post/route.ts')).toMatch(/firstCommentCheck\(params\.workspaceId/)
    expect(read('src/app/api/internal/workspace/[workspaceId]/retry-post/route.ts')).toMatch(/firstCommentCheck\(params\.workspaceId/)
    expect(read('src/app/api/internal/workspace/[workspaceId]/drafts/route.ts')).toMatch(/firstCommentCheck\(workspaceId, \{ actorId: ownerId \}\)/)
    expect(read('src/app/api/internal/workspace/[workspaceId]/update-post/route.ts')).toMatch(/firstCommentCheck\(workspaceId, \{ actorId \}\)/)
    expect(read('src/app/api/internal/workspace/[workspaceId]/schedule-post/route.ts')).toMatch(/firstCommentCheck\(params\.workspaceId/)
    expect(read('src/app/api/v1/posts/route.ts')).toMatch(/firstCommentCheck\(workspaceId\)/)
    // The agent passes the link through on every one of those results.
    const server = read('agent-service/app/mcp/server.py')
    expect(server.match(/"reconnectUrl"/g)?.length).toBeGreaterThanOrEqual(4)
  })

  it('flag the account for the composer', () => {
    expect(read('src/app/api/workspace/[workspaceId]/social-accounts/route.ts')).toMatch(/firstCommentNeedsReconnect: true/)
    expect(read('src/components/workspace/compose/post-replies.tsx')).toMatch(/account\.firstCommentNeedsReconnect === true/)
  })
})
