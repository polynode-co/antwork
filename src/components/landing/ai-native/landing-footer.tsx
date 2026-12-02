import { ClosingAsk, type LandingFooterCta } from './closing-ask'
import { SiteFooter } from './site-footer'

/**
 * Every public page's footer: the page's closing ask, then the M1 footer.
 *
 * A server component on purpose: the footer's directory and its copy render
 * on the server, so only the ask's buttons, the cookie button and the
 * language switch ship to the browser. A client component cannot import this;
 * a client page takes it from a server parent instead: rendered beside it by
 * the page (`/blog` and its `BlogSearch`) or from its route's layout
 * (`/pricing`, `/data-deletion-request`).
 */
export function LandingFooter({ cta }: { cta?: LandingFooterCta } = {}) {
  return (
    <>
      <ClosingAsk cta={cta} />
      <SiteFooter />
    </>
  )
}
