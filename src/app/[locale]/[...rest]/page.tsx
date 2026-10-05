import { notFound } from 'next/navigation'

/**
 * Sends every unmatched path under a locale through `notFound()`.
 *
 * Without it, `/es/anything-unknown` matches no route, and Next answers with
 * the prerendered `/_not-found` document: rendered once at build time, for the
 * path `/_not-found`, so always English. Matching it here renders the root
 * `not-found.tsx` on demand for the real URL instead, which is how a Spanish
 * visitor still gets the Spanish 404. That used to come from the `x-locale`
 * request header, which made every route in the app dynamic (#796).
 *
 * Specific routes always outrank a catch-all, so this only ever sees a path
 * that would have 404'd anyway.
 */
export default function CatchAllNotFound() {
  notFound()
}
