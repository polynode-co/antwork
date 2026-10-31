/**
 * The failed-posts panel on the Posts page. A failed post appears only here
 * (the table and the Failed tab lift it out), so each row must carry its own
 * Delete, and a handle-less account (a Business Profile location) is named,
 * never "@Name".
 */
jest.mock('@/components/auth/auth-context', () => ({ useAuth: () => ({ user: null }) }))
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
// next-intl ships ESM jest cannot load; this reads the real message files and
// fills simple `{arg}` placeholders, which is all these assertions need.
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

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { AttentionPanel } from '@/components/posts/tables/attention-panel'
import type { PostRow } from '@/components/posts/tables/posts-table'
import { accountLabel } from '@/lib/platforms/display-handle'

const DUE = new Date('2026-10-31T11:40:00Z')

function row(account: SocialAccount, text: string): PostRow {
  const post = {
    id: `p-${account.platform}`,
    status: 'failed',
    platform: account.platform,
    accountId: account.id,
    scheduledFor: DUE,
    content: { text },
    platformStatus: { [account.platform]: { status: 'failed', errorMessage: 'Google Business Profile post failed (500)' } },
  } as unknown as ScheduledPost
  return { post, platform: account.platform, account, platformStatus: 'failed', platformAccounts: [{ platform: account.platform, account }] }
}

const gbp = {
  id: 'a1',
  platform: 'google_business',
  accountId: '10',
  accountName: 'Example Advisors',
  accountHandle: '',
  isActive: true,
} as SocialAccount
const x = { id: 'a2', platform: 'x', accountId: '1', accountName: 'Iker', accountHandle: 'example_founder', isActive: true } as SocialAccount

function render(locale: 'en' | 'es', rows: PostRow[]) {
  mockLocale = locale
  return renderToStaticMarkup(
    <AttentionPanel rows={rows} onEditPost={() => {}} onDeletePost={() => {}} onReconnect={() => {}} onRefresh={() => {}} />
  )
}

describe('AttentionPanel', () => {
  it('offers Delete on every failed post', () => {
    const html = render('en', [row(gbp, 'Open late'), row(x, 'Shipped')])
    expect(html.match(/aria-label="Delete"/g)).toHaveLength(2)
    expect(render('es', [row(gbp, 'Abierto')])).toContain('aria-label="Eliminar"')
  })

  it('names a Business Profile location without "@", and keeps "@handle" elsewhere', () => {
    const html = render('en', [row(gbp, 'Open late'), row(x, 'Shipped')])
    expect(html).toContain('Example Advisors · was due')
    expect(html).not.toContain('@Example')
    expect(html).toContain('@example_founder · was due')
  })
})

describe('accountLabel', () => {
  it('is "@handle", or the name when there is no handle worth showing', () => {
    expect(accountLabel(x)).toBe('@example_founder')
    expect(accountLabel({ ...x, accountHandle: '@example_f' })).toBe('@example_f')
    expect(accountLabel(gbp)).toBe('Example Advisors')
    // An address stored as the handle by an earlier connect is never "@" either.
    expect(accountLabel({ ...gbp, accountHandle: '1 Example Square, Bilbao' })).toBe('Example Advisors')
    // An old YouTube channel id is not a handle.
    expect(accountLabel({ platform: 'youtube', accountId: 'UCabcdefghijklmnopqrstuv', accountHandle: 'UCabcdefghijklmnopqrstuv', accountName: 'Chan' } as SocialAccount)).toBe('Chan')
  })
})
