'use client'

import { partnerSlugFromUrl } from './partner-code'

let sent = false

/**
 * A page opened on a partner link (`?via=<slug>`) tells the server once per
 * page load (`/api/partners/click`), which counts the click and keeps it for
 * the signup. Fire and forget: nothing on the page waits on it.
 */
export function notePartnerVisit(): void {
  if (sent || typeof window === 'undefined') return
  const slug = partnerSlugFromUrl(window.location.href)
  if (!slug) return
  sent = true
  fetch('/api/partners/click', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug }),
    keepalive: true,
    credentials: 'same-origin',
  }).catch(() => {
    // error-reporting: log-only — a lost click costs the partner one count; the link still works.
  })
}
