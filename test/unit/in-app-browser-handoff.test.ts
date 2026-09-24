import { readFileSync } from 'fs'
import { join } from 'path'
import { externalBrowserUrl } from '@/lib/in-app-browser'

/**
 * "Open in Safari" on the login page did nothing inside Instagram/LinkedIn/X.
 *
 * It called `window.open(url, '_system')`, a Cordova convention a real WebView
 * ignores, and `window.open` still returned a window so the `_blank` fallback
 * never ran. The handoff has to be a URL the OS routes out of the app.
 */

const IOS_INSTAGRAM =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 340.0.0.0'
const ANDROID_LINKEDIN =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36 LinkedInApp'
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Safari/605.1.15'

const LOGIN = 'https://antwork.io/es/login?website=example.com'

describe('externalBrowserUrl', () => {
  it('hands iOS to Safari through the x-safari scheme, keeping path and query', () => {
    expect(externalBrowserUrl(LOGIN, IOS_INSTAGRAM)).toBe(
      'x-safari-https://antwork.io/es/login?website=example.com'
    )
  })

  it('hands Android to the default browser, with the page as the fallback', () => {
    const url = externalBrowserUrl(LOGIN, ANDROID_LINKEDIN)!
    expect(url.startsWith('intent://antwork.io/es/login?website=example.com#Intent;')).toBe(true)
    expect(url).toContain('scheme=https;')
    expect(url).toContain('action=android.intent.action.VIEW;')
    // No package: the user's own default browser, not a forced Chrome.
    expect(url).not.toContain('package=')
    expect(url).toContain(`S.browser_fallback_url=${encodeURIComponent(LOGIN)};end`)
  })

  it('has no handoff where there is no scheme to use', () => {
    expect(externalBrowserUrl(LOGIN, DESKTOP)).toBeNull()
  })

  it('refuses anything that is not a web URL', () => {
    expect(externalBrowserUrl('javascript:alert(1)', IOS_INSTAGRAM)).toBeNull()
    expect(externalBrowserUrl('not a url', IOS_INSTAGRAM)).toBeNull()
  })
})

describe('the login button', () => {
  const page = readFileSync(
    join(process.cwd(), 'src/app/[locale]/(public)/login/page.tsx'),
    'utf8'
  )

  it('no longer relies on the Cordova-only _system target', () => {
    expect(page).not.toContain("'_system'")
    expect(page).toContain('externalBrowserUrl(url)')
  })
})
