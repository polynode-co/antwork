/**
 * @jest-environment jsdom
 */
/**
 * The in-app banner for a failed renewal (`PastDueBanner`): shown on every
 * billing model that carries a subscription status, only while it is past
 * due, hidden for the rest of the day when dismissed. Its button opens the
 * unpaid invoice, or the portal's card form without one.
 */
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { UserSubscription } from '@/contexts/subscription-context'

let subscription: Partial<UserSubscription> | null = null
const captured: Array<{ event: string; props: Record<string, unknown> }> = []

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('') }))
jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, vars?: Record<string, unknown>) =>
    vars ? `${key}(${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join(',')})` : key,
  useLocale: () => 'en',
}))
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }))
jest.mock('@/components/auth/auth-context', () => ({
  useAuth: () => ({ user: { uid: 'u1', getIdToken: async () => 'token' } }),
}))
jest.mock('@/hooks/use-safe-pathname', () => ({ useSafePathname: () => '/workspace/ws1/calendar' }))
jest.mock('@/contexts/subscription-context', () => ({ useSubscriptionContext: () => ({ subscription }) }))
jest.mock('@/lib/client-failure', () => ({ reportClientFailure: jest.fn() }))
jest.mock('@/lib/posthog-ready', () => ({
  whenPostHogReady: (task: (p: { capture: (e: string, p: Record<string, unknown>) => void }) => void) => {
    task({ capture: (event, props) => captured.push({ event, props }) })
    return () => {}
  },
}))
jest.mock('@/components/billing/trial-ending-banner', () => ({
  formatTrialEnd: (iso: string) => `fmt:${iso}`,
}))

import { PastDueBanner, pastDueBannerOf } from '@/components/billing/past-due-banner'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const DAY = 86_400_000
const future = new Date(Date.now() + 5 * DAY).toISOString()

const plansSub = (pastDueDetail: unknown): Partial<UserSubscription> =>
  ({
    billingModel: 'plans',
    subscriptionStatus: 'active',
    plan: 'free',
    stripeCustomerId: 'cus_1',
    plans: { pastDue: pastDueDetail !== null, pastDueDetail } as never,
  }) as Partial<UserSubscription>

describe('pastDueBannerOf', () => {
  it('shows a plans subscription past due, with its plan, grace end and invoice', () => {
    expect(
      pastDueBannerOf(plansSub({ plan: 'business', graceEndsAt: future, invoiceUrl: 'https://invoice.stripe.com/i/x' }) as never)
    ).toEqual({ planName: 'Business', graceEndsAt: future, invoiceUrl: 'https://invoice.stripe.com/i/x', billingModel: 'plans' })
  })

  it('shows nothing for a plans subscription that is paid', () => {
    expect(pastDueBannerOf(plansSub(null) as never)).toBeNull()
  })

  it('shows an old-model subscription past due, with the grace from its stamp', () => {
    const since = new Date(Date.now() - DAY).toISOString()
    expect(
      pastDueBannerOf({ billingModel: 'legacy', subscriptionStatus: 'past_due', plan: 'pro', subscriptionPastDueSince: since } as never)
    ).toEqual({
      planName: 'Pro',
      graceEndsAt: new Date(Date.parse(since) + 7 * DAY).toISOString(),
      invoiceUrl: null,
      billingModel: 'legacy',
    })
  })

  it('shows nothing when paid, without a subscription, or with billing off', () => {
    expect(pastDueBannerOf({ billingModel: 'legacy', subscriptionStatus: 'active', plan: 'pro' } as never)).toBeNull()
    expect(pastDueBannerOf(null)).toBeNull()
    expect(
      pastDueBannerOf({ ...plansSub({ plan: 'business', graceEndsAt: future, invoiceUrl: null }), billingOff: true } as never)
    ).toBeNull()
  })
})

describe('PastDueBanner', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    window.localStorage.clear()
    captured.length = 0
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const render = async () => {
    await act(async () => {
      root.render(<PastDueBanner />)
    })
  }

  it('renders nothing when the subscription is paid', async () => {
    subscription = plansSub(null)
    await render()
    expect(container.innerHTML).toBe('')
    expect(captured).toEqual([])
  })

  it('names the plan and when it drops to Free, and records that it was shown once a day', async () => {
    subscription = plansSub({ plan: 'business', graceEndsAt: future, invoiceUrl: null })
    await render()
    expect(container.textContent).toContain('title(plan=Business)')
    expect(container.textContent).toContain(`graceUntil(plan=Business,when=fmt:${future})`)
    expect(captured.map((c) => c.event)).toEqual(['past_due_banner_shown'])
    await render()
    expect(captured.map((c) => c.event)).toEqual(['past_due_banner_shown'])
  })

  it('says the account is on Free once the grace is over', async () => {
    subscription = plansSub({ plan: 'builder', graceEndsAt: new Date(Date.now() - DAY).toISOString(), invoiceUrl: null })
    await render()
    expect(container.textContent).toContain('graceOver(plan=Pro)')
  })

  it('hides for the rest of the day when dismissed', async () => {
    subscription = plansSub({ plan: 'business', graceEndsAt: future, invoiceUrl: null })
    await render()
    const dismiss = container.querySelector('button[aria-label="dismiss"]') as HTMLButtonElement
    await act(async () => dismiss.click())
    expect(container.innerHTML).toBe('')
    // A remount the same day stays hidden.
    act(() => root.unmount())
    root = createRoot(container)
    await render()
    expect(container.innerHTML).toBe('')
  })

  it('opens the portal card form when there is no invoice link', async () => {
    subscription = plansSub({ plan: 'business', graceEndsAt: future, invoiceUrl: null })
    const fetchMock = jest.fn(async () => ({ ok: false, json: async () => ({ error: 'nope' }) }))
    ;(globalThis as { fetch?: unknown }).fetch = fetchMock
    await render()
    const button = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'cta')!
    await act(async () => button.click())
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body)
    expect(body).toMatchObject({ customerId: 'cus_1', flow: 'payment_method_update' })
    expect(captured.find((c) => c.event === 'past_due_update_clicked')?.props).toMatchObject({ target: 'portal' })
  })
})
