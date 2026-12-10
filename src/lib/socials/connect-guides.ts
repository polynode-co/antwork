/**
 * The Instagram and Facebook connect troubleshooting guides, and the section
 * each connect outcome links to.
 *
 * The guides are `/docs/troubleshooting/instagram-connect` and
 * `/docs/troubleshooting/facebook-connect`, rendered from
 * `docsTroubleshooting.instagramConnect` / `.facebookConnect`. Every notice,
 * toast and panel about connecting these two networks links to its scenario
 * here rather than spelling out a URL, and `connect-guides.test.ts` checks
 * that each section below is a section id of that guide in both locales, so a
 * renamed anchor fails the build instead of landing at the top of the page.
 */

export const INSTAGRAM_CONNECT_GUIDE = '/docs/troubleshooting/instagram-connect'
export const FACEBOOK_CONNECT_GUIDE = '/docs/troubleshooting/facebook-connect'

export const CONNECT_GUIDE_SECTIONS = {
  instagram: [
    'before-you-start',
    'personal-account',
    'already-connected',
    'wrong-account',
    'iphone-app-bounce',
    'instagram-login-page',
    'username-not-email',
    'choose-on-facebook',
    'facebook-not-finished',
    'checkpoint',
    'cancelled-or-expired',
    'account-limit',
    'ai-link-on-phone',
  ],
  facebook: [
    'before-you-start',
    'edit-settings',
    'no-new-page',
    'no-pages',
    'business-portfolio',
    'page-not-listed',
    'not-finished',
    'permissions',
    'access-revoked',
    'wrong-account',
    'cancelled-or-expired',
    'account-limit',
    'ai-link-on-phone',
  ],
} as const

export type ConnectGuidePlatform = keyof typeof CONNECT_GUIDE_SECTIONS
export type ConnectGuideSection<P extends ConnectGuidePlatform> = (typeof CONNECT_GUIDE_SECTIONS)[P][number]

const GUIDE: Record<ConnectGuidePlatform, string> = {
  instagram: INSTAGRAM_CONNECT_GUIDE,
  facebook: FACEBOOK_CONNECT_GUIDE,
}

export function hasConnectGuide(platform: string | null | undefined): platform is ConnectGuidePlatform {
  return platform === 'instagram' || platform === 'facebook'
}

/** The guide's path, at a section when one is given (`/docs/troubleshooting/facebook-connect#no-pages`). */
export function connectGuideHref<P extends ConnectGuidePlatform>(platform: P, section?: ConnectGuideSection<P>): string {
  return section ? `${GUIDE[platform]}#${section}` : GUIDE[platform]
}

/** The same path under the visitor's locale, for a `window.open` outside next-intl's `Link`. */
export function localizedConnectGuideHref<P extends ConnectGuidePlatform>(
  locale: string,
  platform: P,
  section?: ConnectGuideSection<P>
): string {
  return `${locale === 'es' ? '/es' : ''}${connectGuideHref(platform, section)}`
}
