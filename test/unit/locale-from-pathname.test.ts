import { localeFromPathname } from '@/i18n/config'

// The sign-in email is written in this locale (auth-context sets Firebase's
// `auth.languageCode` from it before sending the link).
describe('localeFromPathname', () => {
  it('reads the locale prefix', () => {
    expect(localeFromPathname('/es/login')).toBe('es')
    expect(localeFromPathname('/es/oauth/consent')).toBe('es')
    expect(localeFromPathname('/es')).toBe('es')
  })

  it('falls back to English for a path with no locale prefix', () => {
    expect(localeFromPathname('/login')).toBe('en')
    expect(localeFromPathname('/auth/finish')).toBe('en')
    expect(localeFromPathname('/')).toBe('en')
    expect(localeFromPathname('/estimate')).toBe('en')
  })
})
