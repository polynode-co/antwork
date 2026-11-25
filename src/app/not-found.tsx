// No stylesheet import (#3355): Next ships this boundary's CSS, with a
// preload, in every page's payload. `NotFoundPage` inlines its CSS the way
// public pages do (components/layout/critical-styles.tsx).
import { NotFoundPage } from '@/components/layout/not-found-page'
import enMessages from '@/messages/en.json'
import esMessages from '@/messages/es.json'

/**
 * Root 404. This is the boundary Next actually renders for a programmatic
 * `notFound()` — a nested `[locale]/not-found.tsx` is not reliably triggered for
 * `notFound()` thrown under a dynamic segment + route groups, so localizing here
 * is what guarantees a Spanish visitor (e.g. an unknown `/es/blog/...` slug)
 * gets a Spanish 404 instead of the black English `global-error` screen.
 *
 * It replaces `[locale]/layout.tsx` when it renders, so it brings its own
 * `<html>` and has no `NextIntlClientProvider`: no next-intl hooks. Copy is read
 * straight from the shared message catalog (only the `notFound` block reaches
 * the client), and the locale is picked from the URL in `NotFoundPage`, never
 * from a request header. See that file for why.
 */
export default function NotFound() {
  return <NotFoundPage copy={{ en: enMessages.notFound, es: esMessages.notFound }} />
}
