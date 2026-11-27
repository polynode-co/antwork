/**
 * A person Instagram refused to tag (code 110, subcode 2207018): the publish
 * failure says so in words, the handle is held on the account, and the next
 * post tagging it is refused at draft and schedule time (prd 2026-11-11..12,
 * three posts on one account failed one after another on the same tag).
 */
// One in-memory social account doc, so recording and reading a hold meet.
const accountDocs = new Map<string, Record<string, Record<string, string>>>()
jest.mock('firebase-admin/firestore', () => ({
  ...jest.requireActual('firebase-admin/firestore'),
  FieldPath: class {
    segments: string[]
    constructor(...segments: string[]) {
      this.segments = segments
    }
  },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        get: async () => ({ data: () => accountDocs.get(id) }),
        update: async (...args: unknown[]) => {
          const doc = accountDocs.get(id) ?? {}
          for (let i = 0; i < args.length; i += 2) {
            const [field, key] = (args[i] as { segments: string[] }).segments
            doc[field] = { ...doc[field], [key]: args[i + 1] as string }
          }
          accountDocs.set(id, doc)
        },
      }),
    }),
  }),
  getAdminStorage: () => ({}),
}))

import { parsePlatformError, wasRecognised, isInstagramUntaggableUser } from '@/lib/platforms/common/error-parser'
import {
  HOLD_MS,
  UNTAGGABLE_FIELD,
  heldUsernames,
  readHeldUsernames,
  recordUntaggableUsernames,
  refusedUsernames,
  untaggableTagProblem,
} from '@/lib/platforms/instagram/untaggable-users'
import { dispatchRefusal } from '@/lib/posts/dispatch-guards'
import { assessPost } from '@/lib/posts/post-readiness'
import { readinessRows } from '@/components/posts/details/readiness'
import type { DraftAssessment } from '@/lib/posts/post-readiness'
import type { UserTag } from '@/types/database'

const refusal = (userMessage: string) =>
  'Instagram API error (400): {"error":{"message":"Invalid user id","code":110,"type":"OAuthException",' +
  `"error_subcode":2207018,"is_transient":false,"error_user_msg":"${userMessage}"}}`
const REFUSAL = refusal('No se puede acceder a los siguientes usuarios: sample.friend')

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
    expect(refusedUsernames([tag('@Sample.Friend')])).toEqual(['sample.friend'])
    expect(refusedUsernames([tag('sample.friend', { mediaIndex: 0 }), tag('sample.friend', { mediaIndex: 1 })])).toEqual(['sample.friend'])
    expect(refusedUsernames([tag('@Sample.Friend')], REFUSAL)).toEqual(['sample.friend'])
  })

  it('is the tagged handle the message names, when several were tagged', () => {
    const tags = [tag('Sample.Friend', { mediaIndex: 0 }), tag('other.person', { mediaIndex: 1 })]
    expect(refusedUsernames(tags, REFUSAL)).toEqual(['sample.friend'])
    expect(refusedUsernames(tags, refusal('The following users cannot be accessed: other.person'))).toEqual(['other.person'])
    expect(refusedUsernames(tags, refusal('No se puede acceder a los siguientes usuarios: sample.friend, other.person'))).toEqual(['sample.friend', 'other.person'])
    // Escaped text in the JSON still reads.
    expect(refusedUsernames(tags, refusal('No se puede acceder a los siguientes usuarios: other.person'.replace('acceder', 'acc\\u00e9der')))).toEqual(['other.person'])
  })

  it('is never a handle only part of a longer one, nor a handle the post did not tag', () => {
    const tags = [tag('friend'), tag('other.person')]
    expect(refusedUsernames(tags, REFUSAL)).toEqual([])
    expect(refusedUsernames([tag('a.one'), tag('b.two')], refusal('No se puede acceder a los siguientes usuarios: c.three'))).toEqual([])
  })

  it('is none when several were tagged and the message names none, or none were tagged', () => {
    expect(refusedUsernames([tag('a.one'), tag('b.two')])).toEqual([])
    expect(refusedUsernames([tag('a.one'), tag('b.two')], 'Instagram API error (400): {"error":{"code":110,"error_subcode":2207018}}')).toEqual([])
    expect(refusedUsernames([], REFUSAL)).toEqual([])
    expect(refusedUsernames(undefined)).toEqual([])
    // A caption @mention is not a media tag.
    expect(refusedUsernames([{ username: 'x', platform: 'instagram', type: 'mention' } as never])).toEqual([])
  })

  it('is held for 7 days', () => {
    const now = Date.parse('2026-11-12T18:00:00Z')
    const recorded = {
      'sample.friend': '2026-11-12T17:00:00Z',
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

describe('a refused post tagging two handles', () => {
  const noMedia = { mediaTypes: async () => new Map(), mediaDurations: async () => new Map() }
  const igPost = (...usernames: string[]) => ({
    platform: 'instagram',
    accountId: 'acc2',
    content: { text: 'Carrusel', mediaUrls: ['https://x.test/a.jpg', 'https://x.test/b.jpg'], userTags: usernames.map((u, i) => tag(u, { mediaIndex: i })) },
  })

  it('holds the handle the message names, so the next post tagging it is refused and one tagging the other is accepted', async () => {
    const failed = igPost('Sample.Friend', 'other.person')
    await recordUntaggableUsernames('acc2', refusedUsernames(failed.content.userTags, REFUSAL))
    expect(Object.keys(accountDocs.get('acc2')?.[UNTAGGABLE_FIELD] ?? {})).toEqual(['sample.friend'])
    expect([...(await readHeldUsernames('acc2'))]).toEqual(['sample.friend'])

    // Schedule time, and the draft, read the account's record themselves.
    expect(await dispatchRefusal('p2', igPost('sample.friend'), 'ws1', noMedia)).toMatchObject({
      error: 'instagram_tag_unavailable',
      usernames: ['sample.friend'],
    })
    const draft = await assessPost(
      { platform: 'instagram', accountId: 'acc2', id: 'p3', workspaceId: 'ws1', text: 'hola', mediaUrls: ['https://x.test/a.jpg'], userTags: [tag('@Sample.Friend')] },
      { phase: 'draft', lookups: noMedia }
    )
    expect(draft.publishBlocker).toMatchObject({ error: 'instagram_tag_unavailable' })
    expect(await dispatchRefusal('p4', igPost('other.person'), 'ws1', noMedia)).toBeNull()
  })

  it('records nothing when the message names neither', async () => {
    await recordUntaggableUsernames('acc3', refusedUsernames(igPost('a.one', 'b.two').content.userTags, REFUSAL))
    expect(accountDocs.has('acc3')).toBe(false)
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
