/**
 * A link Pinterest blocked as spam (429, code 9): held on the account, so the
 * next pin carrying it is refused at draft and schedule time (prd 2026-11-16,
 * five pins on one account failed at publish one after another).
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}), getAdminStorage: () => ({}) }))

import {
  HOLD_MS,
  blockedLinkKey,
  blockedLinkProblem,
  heldLinkKeys,
  pinLink,
} from '@/lib/platforms/pinterest/blocked-links'
import { dispatchRefusal } from '@/lib/posts/dispatch-guards'
import { assessPost } from '@/lib/posts/post-readiness'

const LINK = 'https://shop.example.com/sale?ref=pin'

describe('the link key', () => {
  it('treats case in the host, a fragment and a trailing slash as the same link', () => {
    expect(blockedLinkKey('https://Shop.Example.com/sale/?ref=pin#top')).toBe(blockedLinkKey(LINK.replace('/sale?', '/sale/?')))
    expect(blockedLinkKey('https://shop.example.com/')).toBe(blockedLinkKey('https://shop.example.com'))
    expect(blockedLinkKey('https://shop.example.com/a/')).toBe(blockedLinkKey('https://shop.example.com/a'))
  })

  it('holds the exact link only, not the rest of the site', () => {
    expect(blockedLinkKey('https://shop.example.com/other')).not.toBe(blockedLinkKey('https://shop.example.com/sale'))
  })
})

describe('holding', () => {
  it('holds a link for seven days', () => {
    const now = Date.parse('2026-11-16T06:00:00Z')
    const held = heldLinkKeys(
      { fresh: new Date(now - 1000).toISOString(), stale: new Date(now - HOLD_MS - 1000).toISOString(), junk: 5 },
      now
    )
    expect([...held.keys()]).toEqual(['fresh'])
    expect(held.get('fresh')).toBe(now - 1000 + HOLD_MS)
  })

  it('says when the hold on the link ends, from the recorded refusal time', () => {
    const refusedAt = '2026-12-02T16:01:30.000Z'
    const held = heldLinkKeys({ [blockedLinkKey(LINK)]: refusedAt }, Date.parse('2026-12-02T18:00:00Z'))
    const problem = blockedLinkProblem(LINK, held, 'p1')
    expect(problem).toMatchObject({ error: 'pinterest_link_blocked', heldUntil: '2026-12-09T16:01:30.000Z' })
    expect(String(problem?.message)).toContain('until 2026-12-09 16:01 UTC')
    expect(String(problem?.message)).toContain('Change the link or remove it')
  })

  it('no longer refuses a link once its hold has ended', () => {
    const held = heldLinkKeys({ [blockedLinkKey(LINK)]: '2026-12-02T16:01:30.000Z' }, Date.parse('2026-12-09T16:01:31Z'))
    expect(blockedLinkProblem(LINK, held, 'p1')).toBeNull()
  })

  it('reads the pin link the publisher uses', () => {
    expect(pinLink({ acc1: { link: ` ${LINK} ` } }, 'acc1')).toBe(LINK)
    expect(pinLink({ acc1: { link: '' } }, 'acc1')).toBeNull()
    expect(pinLink({ other: { link: LINK } }, 'acc1')).toBeNull()
  })

  it('refuses only a held link, naming it', () => {
    const held = new Map([[blockedLinkKey(LINK), Date.now() + HOLD_MS]])
    expect(blockedLinkProblem(LINK, held, 'p1')).toMatchObject({ error: 'pinterest_link_blocked', platform: 'pinterest', link: LINK, postId: 'p1' })
    expect(blockedLinkProblem('https://shop.example.com/other', held)).toBeNull()
    expect(blockedLinkProblem(null, held)).toBeNull()
  })
})

describe('the dispatch guard', () => {
  const lookups = (links: string[]) => ({
    mediaTypes: async () => new Map(),
    mediaDurations: async () => new Map(),
    pinterestBlockedLinks: jest.fn(async () => new Map(links.map((link) => [blockedLinkKey(link), Date.now() + HOLD_MS] as const))),
  })
  const pin = (link?: string) => ({
    platform: 'pinterest',
    accountId: 'acc1',
    content: { text: 'Autumn sale', mediaUrls: ['https://x.test/a.jpg'] },
    platformMetadata: { acc1: { boardId: 'b1', ...(link ? { link } : {}) } },
  })

  it('refuses a pin whose link Pinterest blocked, with the settings link', async () => {
    const refusal = await dispatchRefusal('p1', pin(LINK), 'ws1', lookups([LINK]))
    expect(refusal).toMatchObject({ error: 'pinterest_link_blocked', link: LINK })
    expect(String(refusal?.settingsUrl)).toContain('/workspace/ws1/')
  })

  it('lets other links through, and reads the account only for a pin with a link', async () => {
    expect(await dispatchRefusal('p1', pin('https://shop.example.com/other'), 'ws1', lookups([LINK]))).toBeNull()
    const linkless = lookups([LINK])
    expect(await dispatchRefusal('p1', pin(), 'ws1', linkless)).toBeNull()
    expect(linkless.pinterestBlockedLinks).not.toHaveBeenCalled()
    const instagram = lookups([LINK])
    expect(
      await dispatchRefusal('p1', { ...pin(LINK), platform: 'instagram' }, 'ws1', instagram)
    ).toBeNull()
    expect(instagram.pinterestBlockedLinks).not.toHaveBeenCalled()
  })

  it('is heard by the draft too, as a blocker', async () => {
    const draft = await assessPost(
      { ...pin(LINK), id: 'p1', workspaceId: 'ws1', text: 'Autumn sale', mediaUrls: ['https://x.test/a.jpg'] },
      { phase: 'draft', lookups: lookups([LINK]) }
    )
    expect(draft.publishBlocker).toMatchObject({ error: 'pinterest_link_blocked' })
    expect(draft.blocked).toBe(true)
  })
})
