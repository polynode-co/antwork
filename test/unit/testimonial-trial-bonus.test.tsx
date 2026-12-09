/**
 * The testimonial page reached from the review bonus card shows the bonus
 * with the person's own dates: the trial's end now, struck through, and the
 * end once the testimonial is sent, plus a button that says what it earns.
 * Only while the bonus can still be granted; otherwise the page is the plain
 * form with "Submit testimonial".
 */
let mockLocale: 'en' | 'es' = 'en'
let mockFrom: string | null = 'review-bonus'
let mockTrial: Record<string, unknown> | null = null

jest.mock('next-intl', () => {
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  return {
    useLocale: () => mockLocale,
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const raw = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], catalogs[mockLocale]) // eslint-disable-line @typescript-eslint/no-explicit-any
      return String(raw ?? key).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? `{${name}}`))
    },
  }
})
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mockFrom ? `from=${mockFrom}` : ''),
}))
jest.mock('@/i18n/routing', () => ({
  Link: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}))
jest.mock('@/components/auth/auth-context', () => ({
  useAuth: () => ({ user: { uid: 'u1', email: 'a@example.com' }, userProfile: { displayName: 'Ana' } }),
}))
jest.mock('@/contexts/workspace-context', () => ({ useWorkspace: () => ({ currentWorkspace: null }) }))
jest.mock('@/components/billing/trial-ending-banner', () => ({
  useTrialEnding: () => mockTrial,
  clearTrialStatusCache: () => {},
}))
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }))

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TestimonialForm } from '@/components/testimonial/testimonial-form'
import { reviewBonusDates } from '@/components/testimonial/trial-bonus-card'

// Saturday, December 12, 2026, 10:57 in Madrid.
const ENDS_AT = '2026-12-12T09:57:00.000Z'
const eligible = {
  kind: 'trial',
  endsAt: ENDS_AT,
  planId: 'pro',
  planName: 'Pro',
  showBanner: false,
  reviewOffer: { days: 3, sites: [] },
}

const render = () => renderToStaticMarkup(<TestimonialForm />)
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')

describe('reviewBonusDates', () => {
  it('prints both ends on the person’s clock, in their language', () => {
    expect(reviewBonusDates(ENDS_AT, 'en', 'Europe/Madrid')).toEqual({
      now: { date: 'Dec 12', dayTime: 'Saturday, 10:57', dayDate: 'Saturday, Dec 12' },
      after: { date: 'Dec 15', dayTime: 'Tuesday, 10:57', dayDate: 'Tuesday, Dec 15' },
    })
    expect(reviewBonusDates(ENDS_AT, 'es', 'Europe/Madrid')).toEqual({
      now: { date: '12 dic', dayTime: 'sábado, 10:57', dayDate: 'sábado, 12 dic' },
      after: { date: '15 dic', dayTime: 'martes, 10:57', dayDate: 'martes, 15 dic' },
    })
  })

  it('follows the zone: the same instant is another day elsewhere', () => {
    expect(reviewBonusDates('2026-12-12T23:30:00.000Z', 'en', 'America/Los_Angeles').now.date).toBe('Dec 12')
    expect(reviewBonusDates('2026-12-12T23:30:00.000Z', 'en', 'Asia/Tokyo').now.date).toBe('Dec 13')
  })
})

describe('the testimonial page and the review bonus', () => {
  // The page prints on the runner's own clock, so the expected strings come
  // from it too; the zone itself is covered by `reviewBonusDates` above.
  const { now, after } = reviewBonusDates(ENDS_AT, 'en')
  const es = reviewBonusDates(ENDS_AT, 'es')
  beforeEach(() => {
    mockLocale = 'en'
    mockFrom = 'review-bonus'
    mockTrial = eligible
  })

  it('eligible: the card with both dates, the honesty line, and the bonus button', () => {
    const html = render()
    const page = text(html)
    expect(html).toContain('data-testid="trial-bonus-card"')
    expect(page).toContain('Your trial bonus · +3 days')
    expect(page).toContain(`Trial ends now ${now.date} ${now.dayTime}`)
    expect(page).toContain(`After you send this ${after.date} ${after.dayTime}`)
    expect(html).toContain(`>${now.date}</span>`)
    expect(html).toMatch(new RegExp(`line-through[^>]*>${now.date}<`))
    expect(page).toContain(
      `Send it before ${now.date} and your Pro trial runs until ${after.dayDate}. Write it honestly, good or bad: the extra days don't depend on what you write or how you rate Antwork. Once per account.`
    )
    expect(page).toContain('Send and get 3 more days')
    expect(page).not.toContain('Submit testimonial')
  })

  it('eligible, in Spanish', () => {
    mockLocale = 'es'
    const page = text(render())
    expect(page).toContain('Tu regalo de prueba · +3 días')
    expect(page).toContain(`Envíalo antes del ${es.now.date} y tu prueba de Pro durará hasta el ${es.after.dayDate}.`)
    expect(page).toContain('Enviar y conseguir 3 días más')
  })

  it.each([
    ['no trial', () => (mockTrial = null)],
    ['a trial the bonus cannot reach (too early, nothing published)', () => (mockTrial = { ...eligible, reviewOffer: null })],
    ['already granted', () => (mockTrial = { ...eligible, reviewOffer: undefined })],
    ['a cancelled paid plan', () => (mockTrial = { ...eligible, kind: 'plan' })],
    ['opened without from=review-bonus', () => (mockFrom = null)],
  ])('not eligible (%s): the page as before', (_, setup) => {
    setup()
    const html = render()
    expect(html).not.toContain('trial-bonus-card')
    expect(text(html)).toContain('Submit testimonial')
    expect(text(html)).not.toContain('more days')
  })
})
