/**
 * Testimonials — read side, for the landing page's wall of love.
 *
 * Server-only: every read and write goes through the Admin SDK, and
 * `firestore.rules` denies the `testimonials` collection to clients outright.
 * This module must only ever be imported from a server component or a route.
 *
 * This replaced a Senja integration. The half of the job it was doing —
 * storing six short strings — is a Firestore collection. The half worth
 * keeping, the card markup, was ours already. Submissions come from `/testimonial`, which is signed in only, so
 * the document ID is the author's UID and each account has exactly one
 * testimonial. Praise from anyone without an account — a churned user, a tweet
 * worth quoting — is entered through the admin route with `source: 'manual'`.
 */

import { getAdminDb } from './firebase-admin'

/** The shape the wall renders. Unchanged across the Senja removal. */
export type WallTestimonial = {
  id: string
  text: string
  rating: number | null
  name: string
  /** Role and company already joined for display, e.g. "Founder, Example Co". */
  tagline: string | null
  avatar: string | null
}

/** The stored document. Only the fields above ever reach the page. */
export type TestimonialDoc = {
  text: string
  rating: number | null
  name: string
  role: string | null
  company: string | null
  /** Optional link to the person's company. Not rendered yet; kept on record. */
  linkUrl: string | null
  /** For following up and for consent. Never rendered. */
  email: string | null
  /**
   * The account that wrote it, for form submissions. Null for `manual`
   * entries, which is exactly the distinction that matters: a testimonial
   * carrying a UID is provably from a real account with usage behind it.
   */
  uid: string | null
  locale: string
  /** 'form' came through the public page; 'manual' was entered by us. */
  source: 'form' | 'manual'
  approved: boolean
  createdAt: Date
  approvedAt: Date | null
}

export const TESTIMONIALS_COLLECTION = 'testimonials'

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

function toWallTestimonial(id: string, row: Partial<TestimonialDoc>): WallTestimonial | null {
  const text = trimmed(row.text)
  const name = trimmed(row.name)
  // A wall entry needs words and someone to attribute them to.
  if (!text || !name) return null

  const role = trimmed(row.role)
  const company = trimmed(row.company)

  return {
    id,
    text,
    rating: typeof row.rating === 'number' ? row.rating : null,
    name,
    tagline: [role, company].filter(Boolean).join(', ') || null,
    // No avatar storage: the card falls back to initials, which is why this
    // whole feature needs no bucket, no upload and no image optimisation.
    avatar: null,
  }
}

/**
 * Returns the newest testimonials, or an empty array for any failure. The
 * caller renders nothing when empty, so a Firestore outage degrades to a
 * landing page without a wall, never a broken one.
 */
export async function getWallTestimonials(limit = 6): Promise<WallTestimonial[]> {
  try {
    const db = getAdminDb()
    let query = db.collection(TESTIMONIALS_COLLECTION).orderBy('createdAt', 'desc').limit(limit)

    // Composite index (approved ASC, createdAt DESC) is declared in
    // firestore.indexes.json. The non-prd branch drops the filter and needs
    // only the single-field index Firestore creates on its own.
    if (!includesPending()) {
      query = db
        .collection(TESTIMONIALS_COLLECTION)
        .where('approved', '==', true)
        .orderBy('createdAt', 'desc')
        .limit(limit)
    }

    const snapshot = await query.get()

    return snapshot.docs
      .map((doc) => toWallTestimonial(doc.id, doc.data() as Partial<TestimonialDoc>))
      .filter((entry): entry is WallTestimonial => entry !== null)
  } catch (error) {
    // error-reporting: log-only — the section self-hides, and the page is
    // still correct without it. A Firestore failure broad enough to matter
    // will surface on a path that does not degrade this cleanly.
    console.warn('[testimonials] wall fetch failed', error)
    return []
  }
}
