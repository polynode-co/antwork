/**
 * #3357: while a Google sign-in was pending on /login, "Continue with Google"
 * was disabled with a spinner and the email form was locked too, so clicks
 * landed dead and only a reload got past it. Now the page says it is waiting
 * for the Google window and offers both ways on without a reload.
 */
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
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GooglePendingNotice } from '@/components/auth/google-pending-notice'

describe('GooglePendingNotice', () => {
  it.each(['en', 'es'] as const)('says it is waiting and offers both ways on (%s)', (locale) => {
    mockLocale = locale
    const html = renderToStaticMarkup(<GooglePendingNotice onReopen={() => {}} onUseEmail={() => {}} />)
    expect(html).toContain('role="status"')
    expect(html).toMatch(locale === 'en' ? /Waiting for the Google window/ : /Esperando a la ventana de Google/)
    expect(html).toMatch(locale === 'en' ? /Open Google again/ : /Abrir Google otra vez/)
    expect(html).toMatch(locale === 'en' ? /Use the email link/ : /Usar el enlace por email/)
    expect(html).not.toMatch(/login\.magicLink/)
  })
})

describe('the login page while Google is pending', () => {
  const page = readFileSync(join(process.cwd(), 'src/app/[locale]/(public)/login/page.tsx'), 'utf8')

  it('keeps the Google button and the email form usable', () => {
    expect(page).toMatch(/onClick=\{handleGoogleAuth\}\s+disabled=\{sending\}\s+aria-busy=\{oauthLoading\}/)
    expect(page).not.toContain('disabled={sending || oauthLoading}')
    expect(page).not.toContain('disabled={sending || oauthLoading || !email}')
  })

  it('shows the notice while pending, wired to a fresh popup and the email field', () => {
    expect(page).toMatch(/\{oauthLoading && \(\s*<GooglePendingNotice\s+onReopen=\{handleGoogleAuth\}\s+onUseEmail=\{\(\) => emailInputRef\.current\?\.focus\(\)\}/)
  })

  it('ignores the superseded attempt Firebase cancels when the popup is reopened', () => {
    expect(page).toContain('const attempt = ++googleAttemptRef.current;')
    expect(page).toMatch(/if \(attempt !== googleAttemptRef\.current\) \{\s*authAnalytics\.failed\('google'/)
    // Nor may it clear the newer attempt's unfinished-attempt mark (#3356).
    expect(page).toMatch(/if \(attempt === googleAttemptRef\.current\) \{\s*clearGoogleAttempt\(\);\s*setOauthLoading\(false\);\s*\}/)
    expect(page.match(/clearGoogleAttempt\(\);/g)).toHaveLength(2) // here, and once signed in
  })
})
