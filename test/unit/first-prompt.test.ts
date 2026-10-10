import { firstPromptPlatform } from '@/lib/first-prompt'

const linkedin = { platform: 'linkedin' as const, isActive: true, connectedAt: new Date('2026-10-02') }
const instagram = { platform: 'instagram' as const, isActive: true, connectedAt: new Date('2026-10-01') }
const ready = { aiConnected: true, accounts: [linkedin], postsKnown: true, postCount: 0 }

describe('firstPromptPlatform', () => {
  it('shows once an AI and an account are connected and nothing is drafted', () => {
    expect(firstPromptPlatform(ready)).toBe('linkedin')
  })

  it('hides without a connected AI', () => {
    expect(firstPromptPlatform({ ...ready, aiConnected: false })).toBeNull()
  })

  it('hides without an active account', () => {
    expect(firstPromptPlatform({ ...ready, accounts: [] })).toBeNull()
    expect(firstPromptPlatform({ ...ready, accounts: [{ ...linkedin, isActive: false }] })).toBeNull()
  })

  it('disappears once the workspace has any post', () => {
    expect(firstPromptPlatform({ ...ready, postCount: 1 })).toBeNull()
  })

  it('stays hidden while posts are still loading', () => {
    expect(firstPromptPlatform({ ...ready, postsKnown: false })).toBeNull()
  })

  it('names the earliest-connected account, whatever the list order', () => {
    expect(firstPromptPlatform({ ...ready, accounts: [linkedin, instagram] })).toBe('instagram')
  })
})
