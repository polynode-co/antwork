/**
 * Reopening a fan-out campaign in the composer.
 *
 * Pressing Edit on one target used to load that one document: one account
 * selected, one body, and no sign that the campaign had three other targets
 * with their own copy. Saving from there wrote the campaign a *second* time,
 * because the multi-account save path only ever created.
 *
 * So two things are pinned here. `hydrateCampaign` collapses the documents back
 * into the shape the composer edits in (one shared body, per-account forks), and
 * `planCampaignSave` says which documents a save has to update, create and drop
 * — never "create them all again".
 */

import {
  campaignSiblings,
  draftsRetiredBySend,
  hydrateCampaign,
  planCampaignSave,
} from '@/components/workspace/compose/campaign-targets'
import type { ScheduledPost } from '@/types/database'

function post(overrides: Partial<ScheduledPost> & { id: string }): ScheduledPost {
  return {
    workspaceId: 'ws1',
    status: 'draft',
    content: { text: 'shared body' },
    ...overrides,
  } as ScheduledPost
}

describe('campaignSiblings', () => {
  it('returns just the post when it has no campaign', () => {
    const solo = post({ id: 'p1', accountId: 'a1' })
    expect(campaignSiblings(solo, [solo, post({ id: 'p2', accountId: 'a2' })])).toEqual([solo])
  })

  it('collects every editable document sharing the campaign', () => {
    const a = post({ id: 'p1', accountId: 'a1', campaignId: 'c1' })
    const b = post({ id: 'p2', accountId: 'a2', campaignId: 'c1' })
    const other = post({ id: 'p3', accountId: 'a3', campaignId: 'c2' })

    expect(campaignSiblings(a, [a, b, other]).map(p => p.id)).toEqual(['p1', 'p2'])
  })

  it('leaves published and failed targets out of the selection', () => {
    // Pulling a published sibling in would offer to rewrite something that is
    // already out in the world, and the update route refuses it anyway.
    const draft = post({ id: 'p1', accountId: 'a1', campaignId: 'c1' })
    const published = post({ id: 'p2', accountId: 'a2', campaignId: 'c1', status: 'published' })
    const failed = post({ id: 'p3', accountId: 'a3', campaignId: 'c1', status: 'failed' })
    const scheduled = post({ id: 'p4', accountId: 'a4', campaignId: 'c1', status: 'scheduled' })

    expect(campaignSiblings(draft, [draft, published, failed, scheduled]).map(p => p.id))
      .toEqual(['p1', 'p4'])
  })

  it('keeps the clicked post even when the caller list is stale', () => {
    const clicked = post({ id: 'p1', accountId: 'a1', campaignId: 'c1' })
    const known = post({ id: 'p2', accountId: 'a2', campaignId: 'c1' })

    expect(campaignSiblings(clicked, [known]).map(p => p.id)).toEqual(['p1', 'p2'])
  })

  it('does not cross workspaces on a shared campaign id', () => {
    const mine = post({ id: 'p1', accountId: 'a1', campaignId: 'c1' })
    const theirs = post({ id: 'p2', accountId: 'a2', campaignId: 'c1', workspaceId: 'ws2' })

    expect(campaignSiblings(mine, [mine, theirs]).map(p => p.id)).toEqual(['p1'])
  })
})

describe('hydrateCampaign', () => {
  it('selects every target and maps each account to its document', () => {
    const a = post({ id: 'p1', accountId: 'a1', campaignId: 'c1' })
    const b = post({ id: 'p2', accountId: 'a2', campaignId: 'c1' })

    const hydrated = hydrateCampaign(a, [a, b])

    expect(hydrated.accountIds).toEqual(['a1', 'a2'])
    expect(hydrated.edit).toEqual({
      campaignId: 'c1',
      postIdByAccount: { a1: 'p1', a2: 'p2' },
    })
  })

  it('keeps a body that every target shares out of the forks', () => {
    const a = post({ id: 'p1', accountId: 'a1', campaignId: 'c1' })
    const b = post({ id: 'p2', accountId: 'a2', campaignId: 'c1' })

    const hydrated = hydrateCampaign(a, [a, b])

    expect(hydrated.content).toBe('shared body')
    expect(hydrated.forkedTexts).toEqual({})
  })

  it('forks only the targets whose copy differs', () => {
    const a = post({ id: 'p1', accountId: 'a1', campaignId: 'c1' })
    const b = post({ id: 'p2', accountId: 'a2', campaignId: 'c1' })
    const c = post({
      id: 'p3',
      accountId: 'a3',
      campaignId: 'c1',
      content: { text: 'rewritten for a3' },
    })

    const hydrated = hydrateCampaign(a, [a, b, c])

    expect(hydrated.content).toBe('shared body')
    expect(hydrated.forkedTexts).toEqual({ a3: 'rewritten for a3' })
  })

  it('takes the most common body as the shared one, not the clicked target', () => {
    // Opening the forked target should not make everyone else the fork: two
    // tabs marked as rewritten when only one was is a lie about the campaign.
    const forked = post({
      id: 'p1',
      accountId: 'a1',
      campaignId: 'c1',
      content: { text: 'just this one' },
    })
    const b = post({ id: 'p2', accountId: 'a2', campaignId: 'c1' })
    const c = post({ id: 'p3', accountId: 'a3', campaignId: 'c1' })

    const hydrated = hydrateCampaign(forked, [forked, b, c])

    expect(hydrated.content).toBe('shared body')
    expect(hydrated.forkedTexts).toEqual({ a1: 'just this one' })
  })

  it('breaks an all-different tie in favour of the clicked target', () => {
    const a = post({ id: 'p1', accountId: 'a1', campaignId: 'c1', content: { text: 'one' } })
    const b = post({ id: 'p2', accountId: 'a2', campaignId: 'c1', content: { text: 'two' } })

    const hydrated = hydrateCampaign(b, [a, b])

    expect(hydrated.content).toBe('two')
    expect(hydrated.forkedTexts).toEqual({ a1: 'one' })
  })

  it('ignores a target with no account rather than selecting nothing', () => {
    const a = post({ id: 'p1', accountId: 'a1', campaignId: 'c1' })
    const orphan = post({ id: 'p2', campaignId: 'c1' })

    const hydrated = hydrateCampaign(a, [a, orphan])

    expect(hydrated.accountIds).toEqual(['a1'])
    expect(hydrated.edit.postIdByAccount).toEqual({ a1: 'p1' })
  })
})

describe('planCampaignSave', () => {
  const edit = { campaignId: 'c1', postIdByAccount: { a1: 'p1', a2: 'p2' } }

  it('updates in place when the targets are unchanged', () => {
    const plan = planCampaignSave(edit, ['a1', 'a2'])

    expect(plan.update).toEqual([
      { accountId: 'a1', postId: 'p1' },
      { accountId: 'a2', postId: 'p2' },
    ])
    expect(plan.create).toEqual([])
    expect(plan.remove).toEqual([])
  })

  it('creates only the account that was added', () => {
    const plan = planCampaignSave(edit, ['a1', 'a2', 'a3'])

    expect(plan.create).toEqual(['a3'])
    expect(plan.update.map(t => t.postId)).toEqual(['p1', 'p2'])
    expect(plan.remove).toEqual([])
  })

  it('drops the document of an account taken off the picker', () => {
    const plan = planCampaignSave(edit, ['a1'])

    expect(plan.update).toEqual([{ accountId: 'a1', postId: 'p1' }])
    expect(plan.remove).toEqual([{ accountId: 'a2', postId: 'p2' }])
    expect(plan.create).toEqual([])
  })

  it('swapping a target is one create and one remove, not a rebuild', () => {
    const plan = planCampaignSave(edit, ['a1', 'a9'])

    expect(plan.update).toEqual([{ accountId: 'a1', postId: 'p1' }])
    expect(plan.create).toEqual(['a9'])
    expect(plan.remove).toEqual([{ accountId: 'a2', postId: 'p2' }])
  })
})

describe('draftsRetiredBySend', () => {
  const edit = { campaignId: 'c1', postIdByAccount: { li: 'p-li', x: 'p-x', ig: 'p-ig' } }

  it('retires only the drafts of accounts that went out', () => {
    // 2026-11-02: publishing the LinkedIn target alone deleted the X draft too.
    expect(draftsRetiredBySend(edit, ['li'])).toEqual(['p-li'])
  })

  it('retires every draft when the whole campaign went out', () => {
    expect(draftsRetiredBySend(edit, ['li', 'x', 'ig']).sort()).toEqual(['p-ig', 'p-li', 'p-x'])
  })

  it('keeps every draft when nothing went out', () => {
    expect(draftsRetiredBySend(edit, [])).toEqual([])
  })

  it('ignores a sent account the campaign had no draft for', () => {
    expect(draftsRetiredBySend(edit, ['x', 'threads'])).toEqual(['p-x'])
  })
})
