/**
 * Next's own bad-request errors — the server-side sibling of `client-failure.ts`.
 *
 * `onRequestError` reports every server-side error Next catches. That is right
 * for a defect in one of our route handlers or server components. But Next also
 * throws on requests it fully answers itself, where no line of OUR code would
 * change: a request arrives with a malformed RSC header — a stale prefetch
 * replayed after a deploy, a proxy that truncated the header, or a crawler
 * replaying a partial RSC request. Next rejects the request and moves on.
 *
 * Those belong in the log tier, not `$exception` — CLAUDE.md's rule for "we know
 * what this is and it recovers". Filing an issue for one only spends review time,
 * because the automated repair loop cannot fix a request it never sent.
 *
 * The allowlist is matched by message, because these are thrown deep inside
 * `node_modules/next` with no error class we can name. Keep it tight: add an
 * entry only for a Next-internal throw that is unambiguously the client's fault.
 */
const NEXT_BAD_REQUESTS = [
  {
    // `Next-Router-State-Tree` arrived but was not parseable. Thrown by the
    // app-page runtime before any of our code runs.
    match: 'The router state header was sent but could not be parsed.',
    reason: 'router_state_header_unparseable',
  },
  {
    // An RSC request — in practice a `POST /?_rsc=…` carrying a Server Action
    // id the page does not have — against an ISR page. Next renders its own
    // plain-text refusal, then finds that is not an RSC payload it can serve and
    // throws from `app-page-runtime`. It comes from a stale or scripted client,
    // not a browser.
    // Only the `text/plain` form: any other content type here would be ours.
    match: 'Expected RSC response, got text/plain',
    reason: 'rsc_request_got_plain_text',
  },
] as const

/**
 * The reason string for a Next bad-request error, or `undefined` when the error
 * is not one — in which case it must still be reported.
 */
export function nextBadRequestReason(error: unknown): string | undefined {
  const message = error instanceof Error ? error.message : undefined
  if (!message) return undefined
  return NEXT_BAD_REQUESTS.find((entry) => message.includes(entry.match))?.reason
}
