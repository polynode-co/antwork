/**
 * A person Instagram refused to tag (code 110, subcode 2207018): the publish
 * failure says so in words, the handle is held on the account, and the next
 * post tagging it is refused at draft and schedule time (prd 2026-11-11..12,
 * three posts on one account failed one after another on the same tag).
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}), getAdminStorage: () => ({}) }))

import { parsePlatformError, wasRecognised, isInstagramUntaggableUser } from '@/lib/platforms/common/error-parser'
import {
  HOLD_MS,
  heldUsernames,
  refusedUsername,
  untaggableTagProblem,
} from '@/lib/platforms/instagram/untaggable-users'
import { dispatchRefusal } from '@/lib/posts/dispatch-guards'
import { assessPost } from '@/lib/posts/post-readiness'
import { readinessRows } from '@/components/posts/details/readiness'
import type { DraftAssessment } from '@/lib/posts/post-readiness'
import type { UserTag } from '@/types/database'

const REFUSAL =
  'Instagram API error (400): {"error":{"message":"Invalid user id","code":110,"type":"OAuthException",' +
  '"error_subcode":2207018,"is_transient":false,"error_user_msg":"No se puede acceder a los siguientes usuarios: sample.friend"}}'

const tag = (username: string, extra: Record<string, unknown> = {}) => ({ username, platform: 'instagram', type: 'photo_tag', ...extra }) as UserTag

describe('the publish failure', () => {
  it('is recognised and tells the user to fix the tag, not reconnect', () => {
    expect(isInstagramUntaggableUser(REFUSAL)).toBe(true)
    const parsed = parsePlatformError(new Error(REFUSAL), 'instagram')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toMatch(/couldn't tag one of the people tagged/)
    expect(parsed.actionableAdvice).toMatch(/Remove the tag or correct the username/)
    expect(parsed.actionableAdvice).not.toMatch(/reconnect your/i)
    expect(parsed.statusCode).toBe(400)
  })

  it('leaves other Instagram 400s alone', () => {
    expect(isInstagramUntaggableUser('Instagram API error (400): {"error":{"code":36003}}')).toBe(false)
  })
})

describe('the handle that is recorded', () => {
  it('is the one handle a post tagged, normalised', () => {
    expect(refusedUsername([tag('@Sample.Friend')])).toBe('sample.friend')
    expect(refusedUsername([tag('sample.friend', { mediaIndex: 0 }), tag('sample.friend', { mediaIndex: 1 })])).toBe('sample.friend')
  })

  it('is none when several were tagged (Instagram does not say which) or none at all', () => {
    expect(refusedUsername([tag('a.one'), tag('b.two')])).toBeNull()
    expect(refusedUsername([])).toBeNull()
    expect(refusedUsername(undefined)).toBeNull()
    // A caption @mention is not a media tag.
    expect(refusedUsername([{ username: 'x', platform: 'instagram', type: 'mention' } as never])).toBeNull()
  })

  it('is held for 7 days', () => {
    const now = Date.parse('2026-11-12T18:00:00Z')
    const recorded = {
      sample.friend: '2026-11-12T17:00:00Z',
      old: new Date(now - HOLD_MS - 1000).toISOString(),
      junk: 42,
    }
    expect([...heldUsernames(recorded, now)]).toEqual(['sample.friend'])
    expect(heldUsernames(undefined, now).size).toBe(0)
  })
})

describe('the refusal', () => {
  it('names the held handle', () => {
    const problem = untaggableTagProblem([tag('@Sample.Friend'), tag('other')], new Set(['sample.friend']), 'p1')
    expect(problem).toMatchObject({ error: 'instagram_tag_unavailable', platform: 'instagram', usernames: ['sample.friend'], postId: 'p1' })
    expect(String(problem?.message)).toContain('@sample.friend')
  })

  it('is none for handles that are not held', () => {
    expect(untaggableTagProblem([tag('other')], new Set(['sample.friend']))).toBeNull()
    expect(untaggableTagProblem([tag('sample.friend')], new Set())).toBeNull()
  })
})

describe('the dispatch guard', () => {
  const lookups = (held: string[]) => ({
    mediaTypes: async () => new Map(),
    mediaDurations: async () => new Map(),
    instagramHeldTags: jest.fn(async () => new Set(held)),
  })
  const igPost = (userTags: unknown[]) => ({
    platform: 'instagram',
    accountId: 'acc1',
    content: { text: 'Todos los lunes 8:00 pm', mediaUrls: ['https://x.test/a.jpg'], userTags },
  })

  it('refuses a post tagging a held handle, with the edit link', async () => {
    const refusal = await dispatchRefusal('p1', igPost([tag('sample.friend')]), 'ws1', lookups(['sample.friend']))
    expect(refusal).toMatchObject({ error: 'instagram_tag_unavailable', usernames: ['sample.friend'] })
    expect(String(refusal?.editUrl)).toContain('/workspace/ws1/')
  })

  it('lets other tags through, and reads the account only when the post tags someone', async () => {
    expect(await dispatchRefusal('p1', igPost([tag('someone')]), 'ws1', lookups(['sample.friend']))).toBeNull()
    const untagged = lookups(['sample.friend'])
    expect(await dispatchRefusal('p1', igPost([]), 'ws1', untagged)).toBeNull()
    expect(untagged.instagramHeldTags).not.toHaveBeenCalled()
    const linkedin = lookups(['sample.friend'])
    expect(await dispatchRefusal('p1', { platform: 'linkedin', accountId: 'a', content: { text: 'hi', userTags: [tag('sample.friend')] } }, 'ws1', linkedin)).toBeNull()
    expect(linkedin.instagramHeldTags).not.toHaveBeenCalled()
  })

  it('is heard by the draft too, as a blocker', async () => {
    const draft = await assessPost(
      { platform: 'instagram', accountId: 'acc1', id: 'p1', workspaceId: 'ws1', text: 'hola', mediaUrls: ['https://x.test/a.jpg'], userTags: [tag('sample.friend')] },
      { phase: 'draft', lookups: lookups(['sample.friend']) }
    )
    expect(draft.publishBlocker).toMatchObject({ error: 'instagram_tag_unavailable' })
    expect(draft.blocked).toBe(true)
  })
})

describe('the web readiness rows', () => {
  it('show a held tag as "other", not as a media problem', () => {
    const rows = readinessRows({
      platform: 'instagram',
      account: null,
      mediaUrls: ['https://x.test/a.jpg'],
      chars: { characterCount: 4, characterLimit: 2200, overLimit: false } as never,
      firstComment: undefined,
      readiness: { publishBlocker: { error: 'instagram_tag_unavailable' } } as unknown as DraftAssessment,
      verdict: null,
      blockers: [],
    })
    expect(rows.find((r) => r.key === 'media')?.ok).toBe(true)
    expect(rows.find((r) => r.key === 'other')).toEqual({ key: 'other', ok: false })
  })
})
