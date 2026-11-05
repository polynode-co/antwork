/**
 * Countries where an analytics cookie needs the visitor's prior consent: the EU
 * and EEA (ePrivacy Directive), the UK (PECR) and Switzerland. Elsewhere the
 * site uses PostHog's cookie without asking.
 */
const CONSENT_COUNTRIES = new Set([
  // EU
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE',
  'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
  // EEA, UK, Switzerland
  'IS', 'LI', 'NO', 'GB', 'CH',
])

/**
 * Whether to ask for consent, from the country the load balancer sends as
 * `X-Client-Region` (the infrastructure repo's load balancer). An unknown country
 * asks: local runs, and anything the load balancer couldn't place.
 */
/** The visitor's country as a two-letter code, or null when the load balancer didn't send one. */
export function countryCode(region: string | null | undefined): string | null {
  const code = region?.trim().toUpperCase()
  return code && /^[A-Z]{2}$/.test(code) ? code : null
}

export function consentRequired(region: string | null | undefined): boolean {
  // Anything that isn't a country code asks too.
  const code = countryCode(region)
  return !code || CONSENT_COUNTRIES.has(code)
}
