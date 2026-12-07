import { siteNav } from '@/lib/site-nav'
import { getShownStars } from '@/lib/github-stars'
import { LandingHeaderView } from './landing-header-view'

/**
 * Every public page's header.
 *
 * A server component for the same reason as `LandingFooter`: the AI agents and
 * Networks menus are derived from the `/automate` and `/socials` data
 * (`siteNav()`), which is too big to ship to the browser for a list of names.
 * The server resolves the lists and the client view (`landing-header-view.tsx`)
 * gets only names, hrefs and logo paths.
 *
 * So a client component cannot import this. A client page takes it from a
 * server parent instead: rendered beside it by the page (`/blog` and its
 * `BlogSearch`) or from its route's layout (`/pricing`, `/data-deletion-request`).
 *
 * The GitHub button's star count is read here too (`getShownStars`, cached an
 * hour), so the browser never calls GitHub.
 */
export async function LandingHeader() {
  const { sourceGroups, networks } = siteNav()
  const stars = await getShownStars()
  return <LandingHeaderView nav={{ sourceGroups, networks }} stars={stars} />
}
