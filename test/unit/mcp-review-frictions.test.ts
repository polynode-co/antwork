/**
 * Three MCP frictions (#2946): settings sent
 * keyed by platform, an account id retyped a letter off, and get_post_context
 * with no platform on a small workspace.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}), getAdminStorage: () => ({}) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))

import { normalizePlatformOptions, unwrapPlatformKeyed } from '@/lib/posts/draft-input'
import { closestAccount, didYouMeanSentence } from '@/lib/connections/closest-account'

describe('settings keyed by platform', () => {
  const both = { youtube: { title: 'Jupiter at light speed', madeForKids: false }, instagram: { publishType: 'reel' } }

  it("reads this post's own entry", () => {
    expect(unwrapPlatformKeyed('youtube', both)).toEqual(both.youtube)
    expect(unwrapPlatformKeyed('instagram', both)).toEqual({ publishType: 'reel' })
  })

  it('leaves nothing for a platform the map does not name', () => {
    expect(unwrapPlatformKeyed('linkedin', both)).toEqual({})
  })

  it('never unwraps real settings', () => {
    const flat = { title: 'A', youtube: { x: 1 } }
    expect(unwrapPlatformKeyed('youtube', flat)).toBe(flat)
    expect(unwrapPlatformKeyed('youtube', { title: 'A' })).toEqual({ title: 'A' })
  })

  it('no longer refuses the nested map at draft time', () => {
    const result = normalizePlatformOptions('youtube', both, { caller: 'mcp' })
    expect(result).not.toHaveProperty('error')
    expect((result as { patch: Record<string, unknown> }).patch).toMatchObject({ title: 'Jupiter at light speed' })
  })
})

describe('an account id a letter off', () => {
  const accounts = [
    { id: 'Ex4mpleAcc0untIdx0009', platform: 'linkedin', accountName: 'Example Group' },
    { id: 'Qw7NotAlikeAtAll0008', platform: 'instagram', accountName: 'Shop' },
  ]

  it('names the near match', () => {
    expect(closestAccount('Ex4mpleAcc0untId0009', accounts)?.id).toBe('Ex4mpleAcc0untIdx0009')
    expect(didYouMeanSentence(accounts[0])).toContain(`Did you mean 'Ex4mpleAcc0untIdx0009' (linkedin "Example Group")?`)
  })

  it('guesses nothing for a different id, a short one or a tie', () => {
    expect(closestAccount('Zz9UnrelatedIdQwer01', accounts)).toBeNull()
    expect(closestAccount('j4', accounts)).toBeNull()
    const twins = [{ id: 'aaaaaaaaaaaaaaaaaaab' }, { id: 'aaaaaaaaaaaaaaaaaaac' }]
    expect(closestAccount('aaaaaaaaaaaaaaaaaaad', twins)).toBeNull()
    expect(didYouMeanSentence(null)).toBe('')
  })
})
