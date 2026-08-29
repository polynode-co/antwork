/**
 * Field limits for the contact form, shared by the page and the route.
 *
 * One definition on purpose. The route has to enforce these — the browser is
 * not a validator, it is a convenience — but the page has to *state* them, both
 * as `minLength`/`maxLength` so the browser blocks a doomed submit before it
 * costs a round trip, and in the copy that says why. Three copies of "10" drift
 * the moment one of them moves, and the failure mode is a form that rejects
 * input while telling the visitor it is fine.
 */
export const CONTACT_LIMITS = {
  name: { max: 100 },
  /** RFC 5321 maximum. */
  email: { max: 254 },
  subject: { max: 200 },
  /** Long enough to exclude "hi" and "test", short enough not to be a hurdle. */
  message: { min: 10, max: 5_000 },
} as const;

/** The topics the page offers, and the only values the route accepts. */
export const CONTACT_TOPICS = ['general', 'sales', 'support', 'partnership'] as const;

export type ContactTopic = (typeof CONTACT_TOPICS)[number];

/** Which field a rejected submit failed on, so the page can say so. */
export type ContactField = 'name' | 'email' | 'subject' | 'message' | 'type';
