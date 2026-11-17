import { analyticsRefusalFields, billingUrl, limitReply } from '@/lib/billing/limit-reply'

describe('limitReply', () => {
  it('sends every limit to the plan page, tagged with where it came from', () => {
    expect(billingUrl('mcp_posts')).toMatch(/\/billing\?ref=mcp_posts$/)
    expect(billingUrl('mcp_posts', { plan: 'builder', reason: 'post_limit' })).toMatch(/\/billing\?plan=pro&reason=post_limit&ref=mcp_posts$/)
    for (const kind of ['workspaces', 'analytics', 'comments', 'storage'] as const) {
      const reply = limitReply(kind, { limit: 10 })
      expect(reply.upgradeUrl).toContain(`ref=mcp_${kind}`)
      // The page reads plan and reason: the card to highlight and the line saying why.
      expect(reply.upgradeUrl).toMatch(/\/billing\?(plan=pro&)?reason=[a-z_]+&ref=/)
      // The link is in the sentence the model relays, not only beside it.
      expect(reply.userMessage).toContain(reply.upgradeUrl)
      expect(reply.userMessage).toContain("let me know and I'll pick up from here")
      expect(reply.userMessage).not.toMatch(/—/)
    }
  })

  it('words the post limit with the number and the saved draft', () => {
    const { userMessage } = limitReply('posts', { limit: 10, plan: 'Free' })
    expect(userMessage).toContain('10 posts a month included in your Free plan')
    expect(userMessage).toContain('The draft is saved.')
    expect(userMessage).not.toMatch(/—/)
  })

  it('sends the post limit straight to a monthly Pro checkout, in the sentence', () => {
    const { userMessage, upgradeUrl } = limitReply('posts', { limit: 10, plan: 'Free' })
    expect(upgradeUrl).toMatch(/\/pricing\?start=pro&interval=month&ref=mcp_posts$/)
    expect(userMessage).toContain(upgradeUrl)
    expect(userMessage).toContain('Pro has no monthly post limit, for $19 a month ($180 a year)')
    expect(userMessage).toContain("let me know and I'll pick up from here")
  })

  it('checks out the plan the trial gave', () => {
    const { userMessage, upgradeUrl } = limitReply('posts', { limit: 10, plan: 'Free', trialPlan: 'business' })
    expect(upgradeUrl).toContain('start=business&interval=month')
    expect(userMessage).toContain('Business has no monthly post limit, for $29 a month')
  })

  it('says a recent trial is why they are on Free, and offers the other two ways', () => {
    const now = new Date('2026-11-17T10:00:00Z')
    const { userMessage, instruction } = limitReply('posts', {
      limit: 10,
      plan: 'Free',
      trialEndedAt: new Date('2026-11-16T17:07:00Z'),
      cycleEnd: new Date('2026-12-01T00:00:00Z'),
      now,
    })
    expect(userMessage).toMatch(/^Your Pro trial ended on November 16, so your account is on Free now\. /)
    expect(userMessage).toContain("Otherwise I can free a slot by removing a post you've scheduled, or new posts fit again from December 1.")
    expect(instruction).toContain('let them choose')
    expect(instruction).toContain('Do not retry or delete anything until they choose')
  })

  it('leaves out a trial that ended long ago', () => {
    const { userMessage } = limitReply('posts', {
      limit: 10,
      plan: 'Free',
      trialEndedAt: new Date('2026-09-01T00:00:00Z'),
      now: new Date('2026-11-17T10:00:00Z'),
    })
    expect(userMessage).not.toContain('trial ended')
  })

  it('words the storage limit with the plan, the GB and how to make room', () => {
    const { userMessage, upgradeUrl } = limitReply('storage', { limit: 10, plan: 'Pro' })
    expect(upgradeUrl).toContain('/billing?reason=storage_limit&ref=mcp_storage')
    expect(userMessage).toContain('Your Pro plan includes 10 GB of media storage across your workspaces')
    expect(userMessage).toContain('Everything already in your library still publishes')
    expect(userMessage).toContain('deleting files you no longer need frees space')
  })

  it('tells the model to relay, not retry', () => {
    expect(analyticsRefusalFields().message).toMatch(/^A plan limit, not an error/)
  })
  it('storage on the top plan offers no upgrade, only making room', () => {
    const reply = limitReply('storage', { limit: 100, plan: 'Agency', topPlan: true })
    expect(reply.userMessage).toContain('Agency is the largest plan')
    expect(reply.userMessage).not.toContain(reply.upgradeUrl)
    expect(reply.instruction).not.toContain('with its link')
  })
})
