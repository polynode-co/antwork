/**
 * What the Instagram decline panel offers: a new connect gets both sign-ins, a
 * declined "Reconnect with Facebook login" (creator reads) only Facebook's
 * dialog again, because Instagram's own login cannot read other creators (#496).
 */
let mockLocale: 'en' | 'es' = 'en'
jest.mock('next-intl', () => {
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  return {
    useTranslations: (ns: string) => (key: string) =>
      String(`${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], catalogs[mockLocale]) ?? `${ns}.${key}`), // eslint-disable-line @typescript-eslint/no-explicit-any
  }
})
jest.mock('next/image', () => ({ __esModule: true, default: () => null }))
jest.mock('@/i18n/routing', () => ({ Link: () => null }))

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import { InstagramDeclineRecovery } from '@/components/socials/instagram-decline-recovery'

const noop = () => {}
const render = (creatorReads: boolean) =>
  renderToStaticMarkup(
    <InstagramDeclineRecovery creatorReads={creatorReads} onInstagramLogin={noop} onFacebookAgain={noop} onDismiss={noop} />,
  ).replace(/&#x27;/g, "'")

describe.each([
  ['en', en],
  ['es', es],
] as const)('InstagramDeclineRecovery (%s)', (locale, messages) => {
  const copy = messages.socials.instagramDeclineRecovery
  beforeEach(() => {
    mockLocale = locale
  })

  it('offers both sign-ins after a new connect', () => {
    const html = render(false)
    for (const text of [copy.title, copy.instagramLogin, copy.step2, copy.facebookAgain]) expect(html).toContain(text)
    expect(html).not.toContain(copy.creatorReadsStep2)
  })

  it('offers only Facebook again after a creator-reads reconnect, with the portfolio step', () => {
    const html = render(true)
    for (const text of [copy.creatorReadsTitle, copy.creatorReadsBody, copy.creatorReadsStep2, copy.facebookAgain]) {
      expect(html).toContain(text)
    }
    expect(html).not.toContain(copy.instagramLogin)
    expect(html).not.toContain(copy.step2)
  })
})
