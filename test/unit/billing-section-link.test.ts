/**
 * Plan links name the workspace when one is known: the Plan & billing section
 * of its Settings (`/workspace/<id>/settings?section=billing`). Without one
 * they stay `/billing`, which redirects there for the person's workspace.
 */
import { billingHref } from '@/lib/billing/billing-link'
import { analyticsRefusalFields, billingUrl, limitReply } from '@/lib/billing/limit-reply'
import { billingContext } from '@/lib/billing/billing-context'

const ORIGINAL_APP_URL = process.env.APP_URL

beforeAll(() => {
  process.env.APP_URL = 'https://app.test/'
})
afterAll(() => {
  process.env.APP_URL = ORIGINAL_APP_URL
})

describe('billingHref', () => {
  it('opens the workspace billing section, with the plan and the reason', () => {
    expect(billingHref({ workspaceId: 'ws1' })).toBe('/workspace/ws1/settings?section=billing')
    expect(billingHref({ plan: 'builder', reason: 'analytics', workspaceId: 'ws1' })).toBe(
      '/workspace/ws1/settings?section=billing&plan=pro&reason=analytics'
    )
  })

  it('is /billing without a workspace', () => {
    expect(billingHref()).toBe('/billing')
    expect(billingHref({ plan: 'agency', workspaceId: null })).toBe('/billing?plan=agency')
  })
})

describe('billingUrl and limitReply', () => {
  it('builds the absolute section link, keeping ref last', () => {
    expect(billingUrl('mcp_posts', { plan: 'builder', reason: 'post_limit', workspaceId: 'ws1' })).toBe(
      'https://app.test/workspace/ws1/settings?section=billing&plan=pro&reason=post_limit&ref=mcp_posts'
    )
    expect(billingUrl('mcp_posts')).toBe('https://app.test/billing?ref=mcp_posts')
  })

  it("puts the workspace's section link in the sentence the model relays", () => {
    const reply = limitReply('daily_cap', { limit: 3, paidLimit: 10, platform: 'X', workspaceId: 'ws1' })
    expect(reply.upgradeUrl).toBe(
      'https://app.test/workspace/ws1/settings?section=billing&plan=pro&reason=daily_cap&ref=mcp_daily_cap'
    )
    expect(reply.userMessage).toContain(reply.upgradeUrl)
  })

  it('names the next plan up for storage when the caller worked it out', () => {
    const reply = limitReply('storage', { limit: 10, plan: 'Pro', nextPlan: 'business', workspaceId: 'ws1' })
    expect(reply.upgradeUrl).toBe(
      'https://app.test/workspace/ws1/settings?section=billing&plan=business&reason=storage_limit&ref=mcp_storage'
    )
  })

  it('sends X link credits to the section with its anchor', () => {
    expect(limitReply('x_link_credits', { limit: 5, workspaceId: 'ws1' }).upgradeUrl).toBe(
      'https://app.test/workspace/ws1/settings?section=billing&ref=mcp_x_link_credits#x-link-credits'
    )
  })

  it('the analytics refusal links its workspace', () => {
    expect(analyticsRefusalFields('ws1').upgradeUrl).toBe(
      'https://app.test/workspace/ws1/settings?section=billing&plan=pro&reason=analytics&ref=mcp_analytics'
    )
  })

  it("list_workspaces' account billing link opens the given workspace", () => {
    expect(billingContext({}, Date.now(), null, 'ws1').billingUrl).toBe(
      'https://app.test/workspace/ws1/settings?section=billing&ref=mcp_account'
    )
    expect(billingContext({}, Date.now(), null).billingUrl).toBe('https://app.test/billing?ref=mcp_account')
  })
})
