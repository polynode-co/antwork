/**
 * How long the consent page has before its authorization request dies.
 *
 * `/oauth/authorize` passes `expires_at` (epoch seconds) because the code it
 * minted is only redeemable for ten minutes, and the page used to find that out
 * only when the user clicked Authorize. On 2026-09-06 a user left the tab open
 * for fifteen minutes, clicked, and got "Invalid or expired authorization code".
 *
 * Returns the milliseconds left, clamped at 0 once the deadline has passed, or
 * `null` when there is no usable deadline — a link minted before this param
 * existed, or one somebody edited. `null` means "don't guess": the callback's
 * own `authorization_expired` answer still catches it on click.
 */
export function msUntilConsentExpiry(expiresAtParam: string | null, nowMs: number): number | null {
  if (!expiresAtParam || !/^\d+$/.test(expiresAtParam)) return null
  const expiresAtMs = Number(expiresAtParam) * 1000
  if (!Number.isSafeInteger(expiresAtMs)) return null
  return Math.max(0, expiresAtMs - nowMs)
}
