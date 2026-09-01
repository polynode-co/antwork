/**
 * Field limits for the testimonial form, shared by the page and the route.
 *
 * One definition, for the same reason as `contact-limits.ts`: the route has to
 * enforce these and the page has to *state* them, as `minLength`/`maxLength` so
 * the browser blocks a doomed submit before it costs a round trip, and in the
 * copy that says why. Two copies of a number drift the moment one moves, and
 * the failure mode is a form that rejects input while telling the visitor it is
 * fine.
 */
export const TESTIMONIAL_LIMITS = {
  name: { max: 100 },
  /** RFC 5321 maximum. Optional here — see the route. */
  email: { max: 254 },
  role: { max: 80 },
  company: { max: 80 },
  linkUrl: { max: 200 },
  /**
   * Long enough to be a sentence someone meant, short enough to stay a card.
   * The wall lays out in CSS columns, so a 2,000-character entry would set the
   * height of the whole row.
   */
  text: { min: 40, max: 600 },
} as const;

/** Which field a rejected submit failed on, so the page can say so. */
export type TestimonialField = 'name' | 'email' | 'role' | 'company' | 'linkUrl' | 'text' | 'rating';
