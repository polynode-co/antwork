/**
 * A pin's destination: where a click on the pin goes.
 *
 * Pinterest takes any http(s) URL up to 2048 characters as `link` on
 * `POST /v5/pins`. Anything else is refused at publish, so the composer and the
 * publisher both check it here rather than letting a typo fail the pin.
 */
export const PINTEREST_LINK_MAX = 2048

export function isPinterestLink(value: string): boolean {
  if (!value || value.length > PINTEREST_LINK_MAX) return false
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.')
  } catch {
    // error-reporting: log-only — not a URL is the answer, not a failure.
    return false
  }
}
