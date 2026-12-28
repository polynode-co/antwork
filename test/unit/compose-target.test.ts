import { accountForTarget, composeTargetFromSearch, composeTargetSearch, withoutComposeTarget } from '@/lib/compose/compose-target'

const accounts = [
  { id: 'ig1', platform: 'instagram' },
  { id: 'li1', platform: 'linkedin' },
  { id: 'li2', platform: 'linkedin' },
]

describe('?accountId=&platform= on the composer', () => {
  it('opens for that account', () => {
    expect(accountForTarget({ accountId: 'li2', platform: 'linkedin' }, accounts)).toBe('li2')
  })

  it('falls back to the platform when the account is gone or disconnected', () => {
    expect(accountForTarget({ accountId: 'gone', platform: 'linkedin' }, accounts)).toBe('li1')
    expect(accountForTarget({ accountId: null, platform: 'instagram' }, accounts)).toBe('ig1')
  })

  it('then to the plain composer', () => {
    expect(accountForTarget({ accountId: 'gone', platform: 'x' }, accounts)).toBeNull()
    expect(accountForTarget({ accountId: 'gone', platform: null }, accounts)).toBeNull()
  })

  it('reads and writes the same query, and ignores it on a saved post', () => {
    const target = composeTargetFromSearch('?to=compose&accountId=li2&platform=linkedin&utm_source=antwork')
    expect(target).toEqual({ accountId: 'li2', platform: 'linkedin' })
    expect(composeTargetSearch(target)).toBe('?accountId=li2&platform=linkedin')
    expect(composeTargetFromSearch('?postId=p1&accountId=li2')).toBeNull()
    expect(composeTargetFromSearch('?accountId=&platform=a/../b')).toBeNull()
    expect(composeTargetSearch(null)).toBe('')
  })

  it('leaves the rest of the URL when dropped', () => {
    expect(withoutComposeTarget('https://antwork.io/w/compose?accountId=a&platform=x&from=home')).toBe('https://antwork.io/w/compose?from=home')
    expect(withoutComposeTarget('https://antwork.io/w/compose?from=home')).toBeNull()
  })
})
