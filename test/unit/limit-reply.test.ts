import { analyticsRefusalFields, billingUrl, limitReply } from '@/lib/billing/limit-reply'

describe('limitReply', () => {
  it('sends every limit to the plan page, tagged with where it came from', () => {
    expect(billingUrl('mcp_posts')).toMatch(/\/billing\?ref=mcp_posts$/)
    expect(billingUrl('mcp_posts', { plan: 'builder', reason: 'post_limit' })).toMatch(/\/billing\?plan=pro&reason=post_limit&ref=mcp_posts$/)
    for (const kind of ['posts', 'workspaces', 'analytics', 'comments', 'storage'] as const) {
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
