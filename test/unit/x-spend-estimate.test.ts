import { estimateXSpend, xSpendCapUsd, X_LINK_POST_USD, X_POST_USD } from '@/lib/platforms/x/spend-estimate'

describe('X spend estimate', () => {
  it('prices plain posts and link posts at X rates', () => {
    const texts = ['just text', 'see https://antwork.io', 'www.example.com today', 'another plain one']
    const { posts, linkPosts, usd } = estimateXSpend(texts)
    expect(posts).toBe(4)
    expect(linkPosts).toBe(2)
    expect(usd).toBeCloseTo(2 * X_POST_USD + 2 * X_LINK_POST_USD, 2)
  })

  it('reads the cap from the environment, and none when unset', () => {
    const before = process.env.X_MONTHLY_SPEND_CAP_USD
    process.env.X_MONTHLY_SPEND_CAP_USD = '40'
    expect(xSpendCapUsd()).toBe(40)
    delete process.env.X_MONTHLY_SPEND_CAP_USD
    expect(xSpendCapUsd()).toBeNull()
    if (before !== undefined) process.env.X_MONTHLY_SPEND_CAP_USD = before
  })
})
