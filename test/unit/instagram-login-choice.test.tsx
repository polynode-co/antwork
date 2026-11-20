/**
 * Instagram's two sign-ins on Connections (2026-11-10): Connect Instagram goes
 * through Facebook (asks for a Meta Business portfolio); the choice under it,
 * and the automatic fallback after a return without an account, use Instagram's
 * own login (`loginVia=instagram`).
 */
let mockLocale: 'en' | 'es' = 'en'
jest.mock('next-intl', () => {
  const catalogs = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  return {
    useTranslations: (ns: string) => (key: string) =>
      String(`${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], catalogs[mockLocale]) ?? key), // eslint-disable-line @typescript-eslint/no-explicit-any
  }
})
jest.mock('@/i18n/routing', () => ({ Link: () => null }))
jest.mock('@/lib/analytics', () => ({ trackEvent: jest.fn() }))

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { InstagramLoginChoice } from '@/components/connections/instagram-login-choice'
import { preferInstagramLoginNext, takeInstagramLoginNext } from '@/components/socials/instagram-account-check'

describe('InstagramLoginChoice', () => {
  it.each(['en', 'es'] as const)('says what each sign-in needs (%s)', (locale) => {
    mockLocale = locale
    const html = renderToStaticMarkup(<InstagramLoginChoice onChoose={() => {}} />)
    expect(html).toMatch(locale === 'en' ? /Business portfolio/ : /portfolio empresarial/)
    expect(html).toMatch(locale === 'en' ? /Connect with Instagram&#x27;s own login/ : /Conecta con el inicio de sesión de Instagram/)
    expect(html).not.toMatch(/socials\.addNetwork/)
  })
})

describe('the next-connect preference', () => {
  const store = new Map<string, string>()
  beforeAll(() => {
    Object.defineProperty(globalThis, 'window', {
      value: {
        sessionStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => void store.set(k, v),
          removeItem: (k: string) => void store.delete(k),
        },
      },
      configurable: true,
    })
  })

  it('is read once', () => {
    expect(takeInstagramLoginNext()).toBe(false)
    preferInstagramLoginNext()
    expect(takeInstagramLoginNext()).toBe(true)
    expect(takeInstagramLoginNext()).toBe(false)
  })
})

describe('Connections wiring', () => {
  const tab = readFileSync(join(process.cwd(), 'src/components/workspace/socials-tab.tsx'), 'utf8')
  it('falls back after a cancelled or abandoned Instagram connect, and the connect reads it', () => {
    // A decline in Facebook's dialog opens the decline panel first (#3067,
    // instagram-decline-recovery.test.ts); any other cancel still falls back.
    expect(tab).toMatch(/case 'connect_cancelled':[\s\S]{0,600}=== 'instagram'\) preferInstagramLoginNext\(\)/)
    expect(tab).toMatch(/forgetInstagramConfirmed\(\);\s*preferInstagramLoginNext\(\);/)
    expect(tab).toMatch(/takeInstagramLoginNext\(\)[\s\S]{0,200}INSTAGRAM_LOGIN_VIA_PARAM, 'instagram'/)
  })
})
