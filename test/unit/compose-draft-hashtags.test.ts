/**
 * A draft's stored hashtags survive the composer.
 *
 * MCP `create_post` keeps hashtags apart from the copy, in `content.hashtags`.
 * The composer only knows inline `#tags`, and loaded `content.text` alone, so a
 * TikTok draft created with `hashtags=["claude","ai","socialmedia"]` and then
 * published from the composer went out, and was stored, with no hashtags at all
 * (prd, 2026-10-19). Loading now folds them into the text the composer edits,
 * which is also the text every save and publish sends.
 */

import { composerTextOf } from '@/components/workspace/compose/draft-text'
import { hydrateCampaign } from '@/components/workspace/compose/campaign-targets'
import { buildTargetDraftPayload } from '@/components/workspace/compose/draft-payload'
import type { ScheduledPost } from '@/types/database'

function post(overrides: Partial<ScheduledPost> & { id: string }): ScheduledPost {
  return {
    workspaceId: 'ws1',
    status: 'draft',
    content: { text: 'shared body' },
    ...overrides,
  } as ScheduledPost
}

const mcpDraft = post({
  id: 'Ex4mplePostDocId0003',
  accountId: 'tt1',
  platform: 'tiktok',
  content: {
    text: 'Scheduling from Claude now works end to end.',
    mediaUrls: [],
    hashtags: ['claude', 'ai', 'socialmedia'],
  },
})

describe('composerTextOf', () => {
  it('folds stored hashtags into the copy the composer loads', () => {
    expect(composerTextOf(mcpDraft)).toBe(
      'Scheduling from Claude now works end to end.\n\n#claude #ai #socialmedia',
    )
  })

  it('reaches the publish payload, which only carries the composer text', () => {
    const payload = buildTargetDraftPayload({
      accountId: 'tt1',
      text: composerTextOf(mcpDraft),
      mediaUrls: [],
      scheduledFor: new Date('2026-10-19T12:00:00Z'),
      socialAccounts: [{ id: 'tt1', platform: 'tiktok' }],
    })
    for (const tag of ['#claude', '#ai', '#socialmedia']) {
      expect(payload.content.text).toContain(tag)
    }
  })

  it('leaves a post without stored hashtags untouched', () => {
    expect(composerTextOf(post({ id: 'a', content: { text: 'plain  ' } }))).toBe('plain  ')
    expect(composerTextOf(post({ id: 'b', content: { text: 'x', hashtags: [] } }))).toBe('x')
  })

  it('does not add a tag the text already carries, in any case', () => {
    const both = post({
      id: 'c',
      content: { text: 'Shipped it #AI today', hashtags: ['#ai', 'claude', 'claude'] },
    })
    expect(composerTextOf(both)).toBe('Shipped it #AI today\n\n#claude')
  })

  it('treats #ai inside #aitools as a different tag', () => {
    const near = post({ id: 'd', content: { text: 'New #aitools', hashtags: ['ai'] } })
    expect(composerTextOf(near)).toBe('New #aitools\n\n#ai')
  })

  it('is idempotent once the tags are in the text', () => {
    const once = composerTextOf(mcpDraft)
    expect(composerTextOf({ content: { ...mcpDraft.content, text: once } })).toBe(once)
  })

  it('gives the tags alone for a draft with no copy', () => {
    expect(composerTextOf(post({ id: 'e', content: { text: '', hashtags: ['launch'] } }))).toBe('#launch')
  })
})

describe('hydrateCampaign keeps each target\'s hashtags', () => {
  it('folds them into the shared body and the forks', () => {
    const a = post({
      id: 'p1', campaignId: 'c1', accountId: 'tt1',
      content: { text: 'Launch day', hashtags: ['launch'] },
    })
    const b = post({
      id: 'p2', campaignId: 'c1', accountId: 'x1',
      content: { text: 'Launch day', hashtags: ['launch'] },
    })
    const c = post({
      id: 'p3', campaignId: 'c1', accountId: 'li1',
      content: { text: 'Launch day', hashtags: ['b2b'] },
    })
    const hydrated = hydrateCampaign(a, [a, b, c])
    expect(hydrated.content).toBe('Launch day\n\n#launch')
    expect(hydrated.forkedTexts).toEqual({ li1: 'Launch day\n\n#b2b' })
  })
})
