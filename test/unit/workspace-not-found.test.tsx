/**
 * What a workspace link says when the signed-in account cannot open it (an
 * AI's edit link opened while signed in to another account). Until
 * 2026-11-02 the layout showed its loading screen forever instead.
 */
let mockEmail: string | null = 'other@example.com'
jest.mock('@/components/auth/auth-context', () => ({
  useAuth: () => ({ user: mockEmail ? { email: mockEmail } : { email: null }, logout: jest.fn() }),
}))
// The locale-aware Link, prefixing the way `localePrefix: 'as-needed'` does.
// A plain `next/link` to `/home` on an /es page had its prefetch redirected by
// the locale proxy, and Next replays a redirected prefetch: one open tab
// requested /home about 6 times a second (#3575).
jest.mock('@/i18n/routing', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={mockLocale === 'en' ? href : `/${mockLocale}${href}`} {...rest}>{children}</a>
  ),
}))
// next-intl ships ESM jest cannot load; this reads the real message files and
// fills simple `{arg}` placeholders.
let mockLocale: 'en' | 'es' = 'en'
jest.mock('next-intl', () => {
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  return {
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], catalogs[mockLocale]) // eslint-disable-line @typescript-eslint/no-explicit-any
      if (typeof text !== 'string') throw new Error(`missing message ${mockLocale}:${ns}.${key}`)
      return text.replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { WorkspaceNotFound } from '@/components/workspace/workspace-not-found'

describe('WorkspaceNotFound', () => {
  it.each(['en', 'es'] as const)('names the signed-in account and offers a switch (%s)', (locale) => {
    mockLocale = locale
    mockEmail = 'other@example.com'
    const html = renderToStaticMarkup(<WorkspaceNotFound />)
    expect(html).toContain('other@example.com')
    expect(html).toContain(locale === 'en' ? 'href="/home"' : `href="/${locale}/home"`)
    expect(html).toMatch(/<button[^>]*type="button"/)
    expect(html).toContain(locale === 'en' ? 'belongs to another Antwork account' : 'es de otra cuenta de Antwork')
    expect(html).toContain(locale === 'en' ? 'Switch account' : 'Cambiar de cuenta')
  })

  it('reads without an email', () => {
    mockLocale = 'en'
    mockEmail = null
    const html = renderToStaticMarkup(<WorkspaceNotFound />)
    expect(html).toContain("can&#x27;t open")
    expect(html).not.toContain('{email}')
  })
})
