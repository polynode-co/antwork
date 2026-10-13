import { firstPromptAccount } from '@/lib/first-prompt'

const linkedin = { platform: 'linkedin' as const, isActive: true, connectedAt: new Date('2026-10-02'), accountName: 'Iker Gonzalez', accountHandle: 'example_founder' }
const instagram = { platform: 'instagram' as const, isActive: true, connectedAt: new Date('2026-10-01'), accountName: '@antwork.io', accountHandle: 'antwork.io' }
const ready = { aiConnected: true, accounts: [linkedin], postsKnown: true, postCount: 0 }

describe('firstPromptAccount', () => {
  it('shows once an AI and an account are connected and nothing is drafted', () => {
    expect(firstPromptAccount(ready)).toBe(linkedin)
  })

  it('hides without a connected AI', () => {
    expect(firstPromptAccount({ ...ready, aiConnected: false })).toBeNull()
  })

  it('hides without an active account', () => {
    expect(firstPromptAccount({ ...ready, accounts: [] })).toBeNull()
    expect(firstPromptAccount({ ...ready, accounts: [{ ...linkedin, isActive: false }] })).toBeNull()
  })

  it('disappears once the workspace has any post', () => {
    expect(firstPromptAccount({ ...ready, postCount: 1 })).toBeNull()
  })

  it('stays hidden while posts are still loading', () => {
    expect(firstPromptAccount({ ...ready, postsKnown: false })).toBeNull()
  })

  it('names the earliest-connected account, whatever the list order', () => {
    expect(firstPromptAccount({ ...ready, accounts: [linkedin, instagram] })).toBe(instagram)
  })

  it('skips an account that cannot publish, even though it is still active', () => {
    const expired = { ...instagram, tokenHealthStatus: 'expired' as const }
    const reconnect = { ...instagram, tokenHealthStatus: 'needs_reconnection' as const }
    expect(firstPromptAccount({ ...ready, accounts: [linkedin, expired] })).toBe(linkedin)
    expect(firstPromptAccount({ ...ready, accounts: [reconnect] })).toBeNull()
  })

  it('still offers an account that is only expiring, since it can publish today', () => {
    const expiring = { ...instagram, tokenHealthStatus: 'expiring_soon' as const }
    expect(firstPromptAccount({ ...ready, accounts: [linkedin, expiring] })).toBe(expiring)
  })
})
