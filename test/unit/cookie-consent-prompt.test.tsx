/**
 * The cookie prompt's buttons (`ConsentPrompt` in cookie-banner.tsx). AEPD and
 * EDPB: rejecting is as easy and as visible as accepting, so both buttons share
 * one size, sit side by side, and "No thanks" answers in one click.
 */
jest.mock('posthog-js', () => ({ __esModule: true, default: {} }))
jest.mock('@/components/auth/auth-context', () => ({ useAuth: () => ({ user: null }) }))
jest.mock('@/lib/visitor-region', () => ({ visitorRegion: jest.fn() }))
jest.mock('@/i18n/routing', () => {
  const React = jest.requireActual('react')
  return { Link: ({ href, ...rest }: { href: string }) => React.createElement('a', { href, ...rest }) }
})
let mockLocale: 'en' | 'es' = 'en'
jest.mock('next-intl', () => {
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  return {
    useTranslations: (ns: string) => (key: string) =>
      String(`${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], catalogs[mockLocale]) ?? key), // eslint-disable-line @typescript-eslint/no-explicit-any
  }
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ConsentPrompt } from '@/components/analytics/cookie-banner'
import type { ConsentSurface } from '@/lib/cookie-consent'

type El = React.ReactElement<{ children?: React.ReactNode; className?: string; onClick?: () => void; type?: string }>

function buttons(node: React.ReactNode): El[] {
  if (!React.isValidElement(node)) return Array.isArray(node) ? node.flatMap(buttons) : []
  const el = node as El
  const own = el.type === 'button' ? [el] : []
  return [...own, ...React.Children.toArray(el.props.children).flatMap(buttons)]
}

/** Classes that set a button's size, font and width; colour is allowed to differ. */
const sizing = (className = '') =>
  className
    .split(/\s+/)
    .filter((c) => /^(px|py|gap|rounded|font|text-\[|flex-1|justify|border-\[)/.test(c))
    .sort()

describe.each<[ConsentSurface, 'en' | 'es']>([
  ['banner', 'en'],
  ['banner', 'es'],
  ['app', 'en'],
  ['app', 'es'],
])('ConsentPrompt %s (%s)', (surface, locale) => {
  beforeEach(() => {
    mockLocale = locale
  })

  it('renders both answers, side by side, at the same size', () => {
    const tree = ConsentPrompt({ surface, onChoose: () => {} })
    const [accept, reject] = buttons(tree)
    expect(buttons(tree)).toHaveLength(2)
    expect(accept.props.type).toBe('button')
    expect(reject.props.type).toBe('button')
    expect(sizing(reject.props.className)).toEqual(sizing(accept.props.className))
    expect(sizing(accept.props.className)).toEqual(expect.arrayContaining(['flex-1', 'text-[13px]', 'font-semibold']))
    // Accept filled; No thanks outlined in full ink, not greyed or a link.
    expect(accept.props.className).toContain('bg-flame')
    expect(reject.props.className).toContain('text-ink')
    expect(reject.props.className).toContain('border-ink')
    const atRest = (reject.props.className ?? '').split(/\s+/).filter((c) => !c.startsWith('disabled:'))
    expect(atRest.filter((c) => /opacity|underline|^text-ink-(muted|soft)$/.test(c))).toEqual([])
  })

  it('rejecting takes one click', () => {
    const onChoose = jest.fn()
    const [, reject] = buttons(ConsentPrompt({ surface, onChoose }))
    reject.props.onClick?.()
    expect(onChoose).toHaveBeenCalledTimes(1)
    expect(onChoose).toHaveBeenCalledWith(false)
  })

  it('accepting takes one click', () => {
    const onChoose = jest.fn()
    const [accept] = buttons(ConsentPrompt({ surface, onChoose }))
    accept.props.onClick?.()
    expect(onChoose).toHaveBeenCalledWith(true)
  })

  it('says what the cookie is for, links the policy, and labels the buttons', () => {
    const html = renderToStaticMarkup(<ConsentPrompt surface={surface} onChoose={() => {}} />)
    const m = jest.requireActual(`@/messages/${locale}.json`).cookieConsent
    expect(html).toContain('href="/privacy#cookies"')
    expect(html).toContain(`data-surface="${surface}"`)
    for (const text of [m.accept, m.reject, surface === 'app' ? m.app.body : m.body]) {
      expect(html).toContain(text.replace(/'/g, '&#x27;'))
    }
    expect(html).not.toContain('checked')
  })
})
