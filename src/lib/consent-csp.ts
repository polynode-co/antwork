/**
 * The Content-Security-Policy on the OAuth consent page, set per request by
 * `src/proxy.ts`.
 *
 * The consent page is the one page that sends the browser to an address
 * another party registered (the client's `redirect_uri`). Both agent-service
 * and the page itself refuse anything but https, loopback http and app schemes
 * (`oauth-redirect-uri.ts`); this is the third lock. Scripts run only with this
 * request's nonce (Next.js puts it on every script it renders, reading it from
 * the request's CSP header) or, under `'strict-dynamic'`, when a trusted
 * script loads them (webpack chunks, PostHog, Google sign-in, Firebase). With a
 * nonce present, `'unsafe-inline'` is ignored, so a `javascript:` URL cannot
 * run on this origin, and neither can injected inline script.
 *
 * `'self' https: 'unsafe-inline'` are the CSP Level 2 fallback only: a browser
 * that understands nonces and `'strict-dynamic'` ignores all three.
 *
 * Only script, object, base and frame rules: images, styles and connections
 * stay as they are on every other page, so the sign-in flows, logos and
 * analytics are untouched. The page is already rendered per request
 * (`force-dynamic` in its layout), which a nonce needs.
 */
import { createHash, randomBytes } from 'crypto'
import { DOM_MUTATION_GUARD_SOURCE } from '@/lib/dom-mutation-guard'
import { FIRST_PAINT_HINT_SOURCE } from '@/lib/first-paint-hint'

/** `/oauth/consent` and its locale-prefixed forms. */
export function isConsentPath(pathname: string): boolean {
  return /^\/(?:es\/|en\/)?oauth\/consent\/?$/.test(pathname)
}

export function newCspNonce(): string {
  return randomBytes(16).toString('base64')
}

const scriptHash = (source: string) => `'sha256-${createHash('sha256').update(source).digest('base64')}'`

/** The raw `<script>` in `HtmlDocument`'s head carries no nonce; it is allowed by hash. */
export const DOM_GUARD_SCRIPT_HASH = scriptHash(DOM_MUTATION_GUARD_SOURCE)

/** The same for the raw `<script>` the consent page puts before its card (`first-paint-hint.ts`). */
export const FIRST_PAINT_HINT_HASH = scriptHash(FIRST_PAINT_HINT_SOURCE)

export function consentCsp(nonce: string, { dev = false }: { dev?: boolean } = {}): string {
  return [
    `script-src 'nonce-${nonce}' 'strict-dynamic' ${DOM_GUARD_SCRIPT_HASH} ${FIRST_PAINT_HINT_HASH} 'self' https: 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
  ].join('; ')
}
