/**
 * Settings · Invoices (#3321): the menu row sits under Plan & billing for
 * anyone with a Stripe customer, whatever the plan, and is absent without
 * one; with no Stripe customer the section is the empty state and asks
 * nothing of Stripe; a list shows each invoice's PDF and hosted page.
 */
let mockSubscription: Record<string, unknown> | null = null
let mockLocale: 'en' | 'es' = 'en'

jest.mock('next-intl', () => {
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  return {
    useLocale: () => mockLocale,
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], catalogs[mockLocale]) // eslint-disable-line @typescript-eslint/no-explicit-any
      return String(text ?? key).replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock('@/i18n/routing', () => {
  const React = jest.requireActual('react')
  return {
    Link: ({ href, children, className }: { href: string; children: unknown; className?: string }) =>
      React.createElement('a', { href, className }, children),
    useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  }
})
jest.mock('@/components/auth/auth-context', () => ({
  useAuth: () => ({ user: { uid: 'u1', email: 'owner@example.com', displayName: 'Owner', getIdToken: async () => 't' }, userProfile: null }),
}))
jest.mock('@/contexts/workspace-context', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'ws1', name: 'Studio', ownerId: 'u1', createdAt: null } }),
}))
jest.mock('@/contexts/subscription-context', () => ({
  useSubscriptionContext: () => ({ subscription: mockSubscription, loading: false }),
}))
jest.mock('@/components/forms/shared/platform-selector', () => ({ useSocialAccounts: () => ({ socialAccounts: [] }) }))
jest.mock('@/hooks/use-workspace-access', () => ({ useWorkspaceAccess: () => ({ access: null, refresh: jest.fn() }) }))
jest.mock('@/hooks/use-plan-name', () => ({ usePlanName: () => 'Free' }))
jest.mock('@/lib/cookie-consent', () => ({ reopenCookieSettings: jest.fn() }))
jest.mock('@/components/ui/branded-loading', () => ({ BrandedLoading: () => null }))
jest.mock('@/components/billing/plan-billing-section', () => ({ PlanBillingSection: () => null }))
jest.mock('@/components/workspace/workspace-members-section', () => ({
  WorkspaceMembersSection: () => null,
  useWorkspaceMembers: () => ({ members: null }),
}))
jest.mock('@/components/workspace/workspace-approvals-section', () => ({ WorkspaceApprovalsSection: () => null }))
jest.mock('@/components/settings/you-sections', () => ({
  DeleteAccountSection: () => null,
  LanguageSection: () => null,
  NotificationsSection: () => null,
  PrivacySection: () => null,
  ProfileSection: () => null,
  useNotificationPreferences: () => ({ state: null, onCount: 0 }),
  useSignsInWithGoogle: () => false,
}))
jest.mock('@/components/settings/workspace-sections', () => ({
  DeleteWorkspaceSection: () => null,
  WorkspaceIdentitySection: () => null,
  WorkspaceLogo: () => null,
  WorkspaceStatsSection: () => null,
  formatCreated: () => null,
}))

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SettingsPage } from '@/components/settings/settings-page'
import { InvoiceList, formatInvoiceAmount } from '@/components/billing/invoices-section'
import type { InvoiceRow } from '@/lib/billing/invoices'

const fetchSpy = jest.fn()
beforeEach(() => {
  mockLocale = 'en'
  fetchSpy.mockReset()
  global.fetch = fetchSpy as unknown as typeof fetch
})

const PLANS = { tier: 'free' }
const render = (section: 'invoices' | 'profile') =>
  renderToStaticMarkup(<SettingsPage workspaceId="ws1" section={section} focusInvite={false} />)

describe('Invoices menu row', () => {
  it('shows under Plan & billing for a former payer now on Free', () => {
    mockSubscription = { stripeCustomerId: 'cus_A', billingModel: 'plans', plans: PLANS, subscriptionStatus: 'canceled' }
    const html = render('profile')
    expect(html).toContain('href="/workspace/ws1/settings?section=invoices"')
    expect(html.indexOf('section=billing')).toBeLessThan(html.indexOf('section=invoices'))
  })

  it('shows for a payer off the plans page too', () => {
    mockSubscription = { stripeCustomerId: 'cus_A', subscriptionId: 'sub_1', subscriptionStatus: 'active' }
    expect(render('profile')).toContain('section=invoices')
  })

  it('is absent without a Stripe customer', () => {
    mockSubscription = { stripeCustomerId: '', billingModel: 'plans', plans: PLANS }
    const html = render('profile')
    expect(html).not.toContain('section=invoices')
    expect(html).toContain('section=billing')
  })
})

describe('Invoices section', () => {
  it('is the empty state without a Stripe customer, and never fetches', () => {
    mockSubscription = { stripeCustomerId: '', billingModel: 'plans', plans: PLANS }
    const html = render('invoices')
    expect(html).toContain('data-testid="invoices-empty"')
    expect(html).toContain('Invoices appear here after your first payment.')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('has the empty state in Spanish', () => {
    mockLocale = 'es'
    mockSubscription = { stripeCustomerId: '' }
    expect(render('invoices')).toContain('Tus facturas aparecerán aquí después de tu primer pago.')
  })

  it('lists each invoice with its PDF and hosted page', () => {
    const rows: InvoiceRow[] = [
      { id: 'in_1', number: 'AB-0002', date: '2026-11-01T00:00:00.000Z', description: 'Pro', total: 2299, currency: 'eur', status: 'paid', pdfUrl: 'https://pay.stripe.com/p1', hostedUrl: 'https://invoice.stripe.com/h1' },
      { id: 'in_2', number: 'AB-0001', date: '2026-10-01T00:00:00.000Z', description: null, total: 500, currency: 'usd', status: 'void', pdfUrl: null, hostedUrl: null },
    ]
    const html = renderToStaticMarkup(<InvoiceList invoices={rows} />)
    expect(html.match(/data-testid="invoice-row"/g)).toHaveLength(2)
    expect(html).toContain('href="https://pay.stripe.com/p1"')
    expect(html).toContain('href="https://invoice.stripe.com/h1"')
    expect(html).toContain('Download PDF')
    expect(html).toContain('AB-0002')
    expect(html).toContain('Paid')
    expect(html).toContain('Void')
  })

  it('prints the amount with tax in its currency, signed', () => {
    expect(formatInvoiceAmount(2299, 'eur', 'en')).toBe('€22.99')
    expect(formatInvoiceAmount(-500, 'usd', 'en')).toBe('-$5.00')
    expect(formatInvoiceAmount(1500, 'jpy', 'en')).toBe('¥1,500')
  })
})
