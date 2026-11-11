import { withUtm } from '@/lib/emails/lifecycle/shell'

describe('withUtm', () => {
  it('adds the tags as a query', () => {
    expect(withUtm('https://antwork.io/pricing', { campaign: 'c' })).toBe(
      'https://antwork.io/pricing?utm_source=antwork&utm_medium=email&utm_campaign=c'
    )
  })

  it('keeps a #fragment after the query, so the anchor still scrolls', () => {
    expect(withUtm('https://antwork.io/billing#x-link-credits', { campaign: 'c', content: 'item' })).toBe(
      'https://antwork.io/billing?utm_source=antwork&utm_medium=email&utm_campaign=c&utm_content=item#x-link-credits'
    )
  })

  it('appends to an existing query', () => {
    expect(withUtm('https://antwork.io/a?x=1#f', { campaign: 'c' })).toBe(
      'https://antwork.io/a?x=1&utm_source=antwork&utm_medium=email&utm_campaign=c#f'
    )
  })
})
