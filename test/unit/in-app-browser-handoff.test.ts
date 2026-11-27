import { readFileSync } from 'fs'
import { join } from 'path'
import {
  BROWSER_HANDOFF_PARAM,
  cameFromBrowserHandoff,
  externalBrowserUrl,
  withBrowserHandoffFlag,
} from '@/lib/in-app-browser'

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
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
const ANDROID_WEBVIEW =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36'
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

  // #3535: in Chrome, and in a Chrome tab an AI chat app opens (same user
  // agent), Chrome loads a browser-only intent in the same tab.
  it('has no Android handoff outside a WebView it can recognise', () => {
    expect(externalBrowserUrl(LOGIN, ANDROID_CHROME)).toBeNull()
    expect(externalBrowserUrl(LOGIN, ANDROID_WEBVIEW)!.startsWith('intent://')).toBe(true)
  })

  it('has no handoff where there is no scheme to use', () => {
    expect(externalBrowserUrl(LOGIN, DESKTOP)).toBeNull()
  })

  it('refuses anything that is not a web URL', () => {
    expect(externalBrowserUrl('javascript:alert(1)', IOS_INSTAGRAM)).toBeNull()
    expect(externalBrowserUrl('not a url', IOS_INSTAGRAM)).toBeNull()
  })
})

/**
 * On the connect page "Open in my browser" showed in Safari too, where a tap
 * only reloaded the same page (#3337). The handoff URL carries a flag, so the
 * page it opens drops the button even when an in-app view shares Safari's UA.
 */
describe('the browser handoff flag', () => {
  const CONNECT = 'https://antwork.io/en/connect/instagram?token=abc.def&client=claude'

  it('marks the handoff target and survives the iOS and Android schemes', () => {
    const marked = withBrowserHandoffFlag(CONNECT, true)
    expect(cameFromBrowserHandoff(new URL(marked).searchParams)).toBe(true)
    expect(new URL(marked).searchParams.get('token')).toBe('abc.def')
    expect(externalBrowserUrl(marked, IOS_INSTAGRAM)).toBe(`x-safari-${marked}`)
    const android = externalBrowserUrl(marked, ANDROID_LINKEDIN)!
    expect(android).toContain(`${BROWSER_HANDOFF_PARAM}=browser`)
    expect(android).toContain(encodeURIComponent(marked))
  })

  it('is absent on the link the assistant sent, and can be stripped again', () => {
    expect(cameFromBrowserHandoff(new URL(CONNECT).searchParams)).toBe(false)
    const stripped = withBrowserHandoffFlag(withBrowserHandoffFlag(CONNECT, true), false)
    expect(cameFromBrowserHandoff(new URL(stripped).searchParams)).toBe(false)
    expect(new URL(stripped).searchParams.get('client')).toBe('claude')
  })

  it('passes a malformed URL through untouched', () => {
    expect(withBrowserHandoffFlag('not a url', true)).toBe('not a url')
  })
})

describe('the connect page', () => {
  const page = readFileSync(
    join(process.cwd(), 'src/app/[locale]/(public)/connect/[platform]/page.tsx'),
    'utf8'
  )

  it('hands off a flagged URL and offers no second handoff on the page it opens', () => {
    expect(page).toContain('externalBrowserUrl(withBrowserHandoffFlag(pageUrl, true))')
    expect(page).toMatch(/const handoff = pageUrl && !handedOff \?/)
    expect(page).toContain("t('inBrowser'")
  })

  it('says where the way out is on Android when there is no button (#3535)', () => {
    expect(page).toMatch(/const browserMenuHint = android && !handoff/)
    expect(page).toContain("t('androidMenu')")
  })

  it('keeps the flag out of the connect route and the copied link', () => {
    expect(page).toContain('forward.delete(BROWSER_HANDOFF_PARAM)')
    expect(page).toContain('withBrowserHandoffFlag(window.location.href, false)')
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
