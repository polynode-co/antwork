/**
 * Help v3: Report issue (modal body), Request a feature (page) and Support.
 * Every message key these read must exist in both locales (the mock below
 * throws on a missing one), a broken account is named the way Home counts it,
 * and nothing the design marks PROPOSAL (screenshot, stored requests, status
 * page) is rendered.
 */
let mockLocale: 'en' | 'es' = 'en'
jest.mock('next-intl', () => {
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  return {
    useLocale: () => mockLocale,
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const path = `${ns}.${key}`
      const text = path.split('.').reduce((node: any, part) => node?.[part], catalogs[mockLocale]) // eslint-disable-line @typescript-eslint/no-explicit-any
      if (typeof text !== 'string') throw new Error(`missing ${mockLocale} message: ${path}`)
      return text.replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock('next/navigation', () => ({ useParams: () => ({ workspaceId: 'ws1' }) }))
jest.mock('@/i18n/routing', () => {
  const R = jest.requireActual('react')
  return { Link: ({ href, children, ...rest }: any) => R.createElement('a', { href, ...rest }, children) } // eslint-disable-line @typescript-eslint/no-explicit-any
})
jest.mock('next/image', () => {
  const R = jest.requireActual('react')
  return { __esModule: true, default: ({ src, alt }: { src: string; alt: string }) => R.createElement('img', { src, alt }) }
})
jest.mock('@/components/auth/auth-context', () => ({
  useAuth: () => ({ user: { email: 'owner@example.com', displayName: 'Owner' } }),
}))
let mockAccounts: SocialAccount[] = []
let mockPosts: ScheduledPost[] = []
jest.mock('@/contexts/workspace-context', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'ws1', name: 'Nighthawk Pizza' }, scheduledPosts: mockPosts }),
}))
jest.mock('@/contexts/subscription-context', () => ({
  useSubscriptionContext: () => ({ subscription: null }),
}))
jest.mock('@/components/forms/shared/platform-selector', () => ({
  useSocialAccounts: () => ({ socialAccounts: mockAccounts, allAccounts: mockAccounts, loading: false }),
}))
jest.mock('@/components/onboarding/install-panel', () => ({
  useConnectedClientsPolling: () => [{ clientId: 'c1', clientName: 'Claude', createdAt: null, lastActiveAt: null }],
}))
jest.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }))
jest.mock('@/components/ui/dialog', () => {
  const R = jest.requireActual('react')
  const Pass = ({ children, className }: { children: React.ReactNode; className?: string }) =>
    R.createElement('div', { className }, children)
  return { Dialog: Pass, DialogContent: Pass, DialogDescription: Pass, DialogTitle: Pass }
})
jest.mock('@/components/ui/sheet', () => {
  const R = jest.requireActual('react')
  const Pass = ({ children, className }: { children: React.ReactNode; className?: string }) =>
    R.createElement('div', { className }, children)
  return { Sheet: Pass, SheetContent: Pass, SheetDescription: Pass, SheetTitle: Pass }
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { buildNeeds } from '@/lib/home/overview'
import { brokenAccounts, postsAtRisk } from '@/lib/support/broken-accounts'
import { IssueReportBody } from '@/components/navigation/issue-report-modal'
import { RequestFeatureBody } from '@/components/navigation/request-feature-modal'
import SupportPage from '@/app/[locale]/(app)/workspace/[workspaceId]/support/page'

const linkedin = {
  id: 'a1',
  platform: 'linkedin',
  accountName: 'Nighthawk Pizza',
  isActive: true,
  tokenHealthStatus: 'needs_reconnection',
} as unknown as SocialAccount
const x = { id: 'a2', platform: 'x', accountName: 'Nighthawk', isActive: true, tokenHealthStatus: 'healthy' } as unknown as SocialAccount
const expiring = { ...x, id: 'a3', tokenHealthStatus: 'expiring_soon' } as unknown as SocialAccount
const scheduledTo = (accountId: string) =>
  ({ id: `p-${accountId}`, status: 'scheduled', accountId, platform: 'linkedin', content: { text: 'Friday bites' } }) as unknown as ScheduledPost

describe('brokenAccounts', () => {
  it('is the reconnect need Home counts, never an expiring one', () => {
    const accounts = [linkedin, x, expiring]
    const need = buildNeeds(accounts, [], 0, { emptyWeek: false }).find((n) => n.kind === 'reconnect')
    expect(brokenAccounts(accounts)).toEqual([linkedin])
    expect(need?.count).toBe(1)
  })

  it('counts only scheduled posts to a broken account', () => {
    expect(postsAtRisk([scheduledTo('a1'), scheduledTo('a1'), scheduledTo('a2')], [linkedin])).toBe(2)
  })
})

describe.each(['en', 'es'] as const)('help v3 in %s', (locale) => {
  beforeEach(() => {
    mockLocale = locale
    mockAccounts = [linkedin, x]
    mockPosts = [scheduledTo('a1')]
  })

  it('Report issue leads with the reconnect, and sends only what the route sends', () => {
    const html = renderToStaticMarkup(<IssueReportBody onClose={() => {}} busy={false} onBusy={() => {}} workspaceId="ws1" />)
    expect(html).toContain('Nighthawk Pizza')
    expect(html).toContain('href="/workspace/ws1/connections"')
    expect(html).not.toMatch(/screenshot|captura/i)
  })

  it('Report issue on a phone keeps the form and drops the hint', () => {
    const html = renderToStaticMarkup(<IssueReportBody compact onClose={() => {}} busy={false} onBusy={() => {}} workspaceId="ws1" />)
    expect(html).not.toContain('href="/workspace/ws1/connections"')
    expect(html).toContain('owner@example.com')
  })

  it('Request a feature is a modal with the changelog link and no stored requests', () => {
    const html = renderToStaticMarkup(
      <RequestFeatureBody workspaceId="ws1" onClose={() => {}} busy={false} onBusy={() => {}} />,
    )
    expect(html).toContain('href="/changelog"')
    expect(html).toContain('feature-what')
    expect(html).not.toContain('Your requests')
  })

  it('Support checks name the broken account and link the fix', () => {
    const html = renderToStaticMarkup(<SupportPage />)
    expect(html).toContain('LinkedIn · Nighthawk Pizza')
    expect(html).toContain('href="/workspace/ws1/connections"')
    expect(html).not.toContain('status.antwork.io')
  })
})
