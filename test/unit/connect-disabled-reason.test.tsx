/**
 * #2903: people rage-clicked a disabled Connect on Connections. A plans user
 * whose document lacked the old `plan` / `subscriptionStatus` stamp got `null`
 * from `/api/user/subscription`, so the page lost `billingModel` and `plans`
 * and fell back to the legacy account limit: Connect disabled for trial users
 * with two accounts, its reason only in a tooltip.
 */
jest.mock('next-intl', () => {
  const en = jest.requireActual('@/messages/en.json')
  return {
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], en) // eslint-disable-line @typescript-eslint/no-explicit-any
      return String(text ?? key).replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})
jest.mock('@/i18n/routing', () => ({ Link: ({ children }: { children: React.ReactNode }) => children }))
jest.mock('next/image', () => ({ __esModule: true, default: () => null }))

const getUserSubscription = jest.fn()
const syncSubscriptionFromStripe = jest.fn()
const getBillingModel = jest.fn()
jest.mock('@/services/subscription-service', () => ({
  SubscriptionService: {
    getUserSubscription: (...a: unknown[]) => getUserSubscription(...a),
    syncSubscriptionFromStripe: (...a: unknown[]) => syncSubscriptionFromStripe(...a),
    getLastSyncedAt: jest.fn(),
  },
}))
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: async () => ({ userId: 'u1' }) }))
jest.mock('@/lib/billing/billing-model', () => ({ getBillingModel: (...a: unknown[]) => getBillingModel(...a) }))
jest.mock('@/lib/billing/account-allowance-server', () => ({ getAccountAllowance: async () => 2 }))
jest.mock('@/lib/billing/plans-summary', () => ({ getPlansSummary: async () => ({ tier: 'trial', accountLimit: 5, accountsUsed: 2 }) }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ get: async () => ({ data: () => ({}) }) }) }) }),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import en from '@/messages/en.json'
import { GET } from '@/app/api/user/subscription/route'
import { AddNetworkPanel } from '@/components/connections/add-network-panel'

const request = () => new Request('https://antwork.io/api/user/subscription') as unknown as Parameters<typeof GET>[0]

beforeEach(() => {
  getUserSubscription.mockResolvedValue(null)
  syncSubscriptionFromStripe.mockResolvedValue(null)
})

describe('/api/user/subscription for a plans user with no legacy stamp', () => {
  it('still answers the billing model and the plans summary', async () => {
    getBillingModel.mockResolvedValue('plans')
    const body = await (await GET(request())).json()
    expect(body).toEqual(expect.objectContaining({ billingModel: 'plans', plan: 'free', plans: expect.objectContaining({ tier: 'trial' }) }))
  })

  it('keeps answering null for a legacy user with no subscription', async () => {
    getBillingModel.mockResolvedValue('legacy')
    expect(await (await GET(request())).json()).toBeNull()
  })
})

describe('Connections', () => {
  const TAB = readFileSync(join(process.cwd(), 'src/components/workspace/socials-tab.tsx'), 'utf8')

  it('applies the legacy account limit only to someone known to be on it', () => {
    expect(TAB).toContain("const isLegacyBilled = !!subscription && subscription.billingModel !== 'usage' && subscription.billingModel !== 'plans'")
    expect(TAB).toMatch(/const isLimitReached =\s+isLegacyBilled &&/)
  })

  const panel = (over: Partial<React.ComponentProps<typeof AddNetworkPanel>>) =>
    renderToStaticMarkup(
      <AddNetworkPanel accounts={[]} selected="instagram" onSelect={() => {}} onConnect={() => {}} limitReached={false} isComingSoon={() => false} {...over} />
    )

  it('says next to a disabled Connect why it is disabled, not only in a tooltip', () => {
    const html = panel({ limitReached: true })
    expect(html).toContain('disabled=""')
    expect(html).toContain(`role="status"`)
    expect(html).toContain(en.socials.platforms.accountLimitReached)
  })

  it('says nothing extra while Connect works', () => {
    expect(panel({})).not.toContain(en.socials.platforms.accountLimitReached)
  })
})
