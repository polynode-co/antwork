/**
 * Senja read API — testimonials for the landing page's wall of love.
 *
 * Server-only: `SENJA_API_KEY` is deliberately not a `NEXT_PUBLIC_` var, so this
 * module must only ever be imported from a server component.
 *
 * We fetch and render the testimonials ourselves instead of dropping in Senja's
 * `platform.js` embed. The embed renders into a shadow root, which Tailwind
 * can't reach, so it would arrive with Senja's styling on the one page whose
 * look we care most about — and it would put a third-party script on our
 * highest-intent page.
 *
 * Note: Senja lists the REST API as a Starter-plan feature and we're on Free.
 * It works today, but it is not an entitlement we hold, so treat a suddenly
 * empty wall as a plan problem before debugging the code.
 */

const SENJA_TESTIMONIALS_URL = 'https://api.senja.io/v1/testimonials'

export type WallTestimonial = {
  id: string
  text: string
  rating: number | null
  name: string
  /** Role and company already joined for display, e.g. "Founder, Example Co". */
  tagline: string | null
  avatar: string | null
}

/** Every field is optional on the wire — Senja omits what was never collected. */
type SenjaRow = {
  id?: string
  text?: string
  rating?: number
  customer_name?: string
  customer_tagline?: string | null
  customer_company?: string | null
  customer_avatar?: string | null
}

function trimmed(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/**
 * Pending (unapproved) testimonials render everywhere except production, so a
 * wall can be built and reviewed on localhost and on dev before anyone has
 * approved a real one. Production shows approved testimonials only.
 */
function includesPending(): boolean {
  return process.env.NEXT_PUBLIC_ENV !== 'prd'
}

function toWallTestimonial(row: SenjaRow): WallTestimonial | null {
  const text = trimmed(row.text)
  const name = trimmed(row.customer_name)
  // A wall entry needs words and someone to attribute them to. Senja also
  // holds video entries and form submissions that have neither.
  if (!text || !name) return null

  const role = trimmed(row.customer_tagline)
  const company = trimmed(row.customer_company)

  return {
    id: row.id ?? name,
    text,
    rating: typeof row.rating === 'number' ? row.rating : null,
    name,
    tagline: [role, company].filter(Boolean).join(', ') || null,
    avatar: trimmed(row.customer_avatar),
  }
}

/**
 * Returns the newest text testimonials, or an empty array for any failure —
 * missing key, non-200, malformed body. The caller renders nothing when empty,
 * so Senja being down degrades to a landing page without a wall, never a broken
 * one.
 */
export async function getWallTestimonials(limit = 6): Promise<WallTestimonial[]> {
  const apiKey = process.env.SENJA_API_KEY
  if (!apiKey) return []

  const params = new URLSearchParams({
    type: 'text',
    sort: 'date',
    order: 'desc',
    limit: String(limit),
  })
  if (!includesPending()) params.set('approved', 'true')

  let payload: unknown
  try {
    const response = await fetch(`${SENJA_TESTIMONIALS_URL}?${params}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      // Matches the landing page's own `revalidate`, so a newly approved
      // testimonial appears within the hour with no redeploy.
      next: { revalidate: 3600 },
    })
    if (!response.ok) {
      // error-reporting: log-only — third-party fetch, the section self-hides.
      console.warn(`[senja] testimonials fetch failed with ${response.status}`)
      return []
    }
    payload = await response.json()
  } catch (error) {
    // error-reporting: log-only — third-party fetch, the section self-hides.
    console.warn('[senja] testimonials fetch threw', error)
    return []
  }

  const rows = Array.isArray(payload)
    ? payload
    : (payload as { testimonials?: unknown })?.testimonials
  if (!Array.isArray(rows)) return []

  return rows
    .map((row) => toWallTestimonial(row as SenjaRow))
    .filter((entry): entry is WallTestimonial => entry !== null)
}
