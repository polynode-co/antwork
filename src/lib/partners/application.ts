/**
 * The /partners application form's fields and limits, shared by the form and
 * `/api/partners/apply` so both refuse the same input.
 */

export const PARTNER_APPLICATIONS = 'partner_applications'

export const APPLICATION_LIMITS = {
  name: { max: 100 },
  email: { max: 200 },
  link: { max: 300 },
  audience: { max: 300 },
  message: { max: 2000 },
} as const

export type ApplicationField = keyof typeof APPLICATION_LIMITS

export interface PartnerApplication {
  name: string
  email: string
  /** Where their audience is: a channel, a newsletter, a site. */
  link: string
  /** Who they reach and how many, in their words. */
  audience: string
  message: string
}

/** Loose on purpose: it only rejects what cannot be an address. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@.]+\.[^\s@]+$/

const str = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\r\t]+/g, ' ').trim() : '')

/** The application from a request body, or the first field that fails. */
export function parseApplication(body: Record<string, unknown>): { ok: true; value: PartnerApplication } | { ok: false; field: ApplicationField } {
  const value: PartnerApplication = {
    name: str(body.name),
    email: str(body.email).toLowerCase(),
    link: str(body.link),
    audience: str(body.audience),
    message: str(body.message),
  }
  if (!value.name || value.name.length > APPLICATION_LIMITS.name.max) return { ok: false, field: 'name' }
  if (!EMAIL_SHAPE.test(value.email) || value.email.length > APPLICATION_LIMITS.email.max) return { ok: false, field: 'email' }
  if (!value.link || value.link.length > APPLICATION_LIMITS.link.max) return { ok: false, field: 'link' }
  if (!value.audience || value.audience.length > APPLICATION_LIMITS.audience.max) return { ok: false, field: 'audience' }
  if (value.message.length > APPLICATION_LIMITS.message.max) return { ok: false, field: 'message' }
  return { ok: true, value }
}
