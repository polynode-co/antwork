import { SETTLE_MS, pickDigests, recentManagerCampaignIds, type ManagerDraft } from '@/lib/manager/digest'

const NOW = Date.UTC(2026, 9, 15, 12, 0)
const draft = (ownerId: string, minutesAgo: number, extra: Partial<ManagerDraft> = {}): ManagerDraft => ({
  ownerId,
  workspaceId: 'ws-1',
  accountId: 'acc-1',
  createdAt: NOW - minutesAgo * 60_000,
  ...extra,
})

describe('pickDigests', () => {
  it('digests a finished run once, counting drafts and accounts', () => {
    const drafts = [draft('u1', 30), draft('u1', 29, { accountId: 'acc-2' }), draft('u1', 28)]
    expect(pickDigests(drafts, new Map(), NOW)).toEqual([
      { ownerId: 'u1', workspaceId: 'ws-1', count: 3, accounts: 2, newestAt: NOW - 28 * 60_000 },
    ])
  })

  it('waits while a run is still writing drafts', () => {
    expect(pickDigests([draft('u1', 30), draft('u1', 2)], new Map(), NOW)).toEqual([])
    expect(SETTLE_MS).toBe(10 * 60_000)
  })

  it('never announces the same drafts twice', () => {
    const drafts = [draft('u1', 90), draft('u1', 80)]
    expect(pickDigests(drafts, new Map([['u1', NOW - 70 * 60_000]]), NOW)).toEqual([])
  })

  it('counts only drafts newer than the last digest', () => {
    const drafts = [draft('u1', 300), draft('u1', 40), draft('u1', 35)]
    const [d] = pickDigests(drafts, new Map([['u1', NOW - 200 * 60_000]]), NOW)
    expect(d.count).toBe(2)
  })

  it('links to the workspace with the most new drafts', () => {
    const drafts = [draft('u1', 30, { workspaceId: 'a' }), draft('u1', 30, { workspaceId: 'b' }), draft('u1', 20, { workspaceId: 'b' })]
    expect(pickDigests(drafts, new Map(), NOW)[0].workspaceId).toBe('b')
  })

  it('keeps owners apart', () => {
    const out = pickDigests([draft('u1', 30), draft('u2', 30), draft('u2', 1)], new Map(), NOW)
    expect(out.map((d) => d.ownerId)).toEqual(['u1'])
  })
})

describe('recentManagerCampaignIds', () => {
  it('is today and yesterday in UTC', () => {
    expect(recentManagerCampaignIds(NOW)).toEqual(['manager-2026-10-15', 'manager-2026-10-14'])
  })
})
