/**
 * Drafting on an account paused above the plan's limit names the pause and
 * the picker, not "not found, or disconnected" (2026-11-12, a trial ended and
 * create_post got the wrong answer twice). The API keeps `account_unresolved`.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}), getAdminStorage: () => ({}) }))

import { pausedAccountRefusal } from '@/lib/socials/paused-account-refusal'
import { prepareDraft } from '@/lib/posts/draft-entries'
import { createDraftContext, type DraftAccount } from '@/lib/posts/draft-input'

const paused = {
  id: 'acc1',
  workspaceId: 'ws1',
  platform: 'youtube',
  isActive: false,
  billingState: 'paused',
} as unknown as DraftAccount

describe('pausedAccountRefusal', () => {
  it('answers account_paused with the picker for a paused account of this workspace', () => {
    const refusal = pausedAccountRefusal(paused, 'ws1')
    expect(refusal?.error).toBe('account_paused')
    expect(refusal?.message).toContain('youtube account is paused')
    expect(refusal?.chooseActiveUrl).toMatch(/\/workspace\/ws1\/connections\?choose=active$/)
  })

  it('is null for another workspace, an active account or no account', () => {
    expect(pausedAccountRefusal(paused, 'ws2')).toBeNull()
    expect(pausedAccountRefusal({ ...paused, billingState: 'billable', isActive: true }, 'ws1')).toBeNull()
    expect(pausedAccountRefusal(undefined, 'ws1')).toBeNull()
  })
})

describe('prepareDraft on a paused account', () => {
  const spec = { accountId: 'acc1', text: 'hello' }

  it('tells the AI the account is paused', async () => {
    const out = await prepareDraft(createDraftContext('ws1'), spec, 0, paused, 'mcp')
    expect(out).toMatchObject({ error: 'account_paused' })
    expect(out).toHaveProperty('chooseActiveUrl')
  })

  it('keeps the API answer', async () => {
    const out = await prepareDraft(createDraftContext('ws1'), spec, 0, paused, 'api')
    expect(out).toMatchObject({ error: 'account_unresolved' })
  })
})
