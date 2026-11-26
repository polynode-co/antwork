import { siteNav } from '@/lib/site-nav'
import { LandingFooterView, type LandingFooterCta } from './landing-footer-view'

/**
 * Every public page's footer.
 *
 * A server component on purpose: the AI apps, Agents & automation and Networks
 * columns are derived from the `/automate` and `/socials` data (`siteNav()`),
 * which is too big to ship to the browser for a list of names. The server
 * resolves the lists and the client view (`landing-footer-view.tsx`) gets only
 * the names and hrefs.
 *
 * So a client component cannot import this. A client page takes it from a
 * server parent instead: rendered beside it by the page (`/blog` and its
 * `BlogSearch`) or from its route's layout (`/pricing`, `/data-deletion-request`).
 */
export function LandingFooter({ cta }: { cta?: LandingFooterCta } = {}) {
  return <LandingFooterView cta={cta} nav={siteNav()} />
}
