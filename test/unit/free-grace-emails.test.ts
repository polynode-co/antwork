import { freeGraceEnding } from '@/lib/emails/lifecycle/free-grace-ending'
import { freeGraceEndingToday } from '@/lib/emails/lifecycle/free-grace-ending-today'
import { freeGraceEnded } from '@/lib/emails/lifecycle/free-grace-ended'
import { LIFECYCLE_EMAILS } from '@/lib/emails/lifecycle'
import { PLANS } from '@/lib/billing/entitlements'
import { usd } from '@/lib/billing/plan-copy-vars'

/**
 * The two notices before the migrated users' unlimited posts end. They go to
 * every such user, active or not, so each number sits behind a condition that
 * is false for someone with none; and they describe what the end actually
 * does: nothing is moved, queued posts still publish and fill Free's month.
 */
const P = 'event.properties'
const OFF = PLANS.foundingOffer.percentOff
const firstYear = (yearly: number) => (yearly * (100 - OFF)) / 100
const EMAILS = [freeGraceEnding, freeGraceEndingToday]
/** The innermost `{% if %}...{% endif %}`, so nested plurals strip from the inside out. */
const BLOCK = /{% if [^%]*%}(?:(?!{% if )[\s\S])*?{% endif %}/g
/** Every conditional paragraph removed, nested ones included. */
const stripConditionals = (body: string): string => {
  let prev = ''
  let out = body
  while (out !== prev) {
    prev = out
    out = out.replace(BLOCK, '')
  }
  return out
}

describe('free grace ending emails', () => {
  it('are registered, so they render into the PostHog artifact', () => {
    for (const email of EMAILS) expect(LIFECYCLE_EMAILS).toContain(email)
  })

  it('date the end in the subject, in both languages', () => {
    expect(freeGraceEnding.subject).toContain(`Your unlimited posts end on {{ ${P}.grace_ends_on_en }}`)
    expect(freeGraceEnding.subject).toContain(`{{ ${P}.grace_ends_on_es }}`)
    expect(freeGraceEndingToday.subject).toContain('Today is your last day of unlimited posts')
    expect(freeGraceEndingToday.subject).toContain('Hoy es tu último día de posts ilimitados')
  })

  it('keeps every number behind a condition that is false at zero', () => {
    for (const email of EMAILS) {
      for (const body of [email.html, email.text]) {
        expect(body).toContain(`{% if ${P}.posts_total > 0 and ${P}.posts_last_30d_over_free > 0 %}`)
        expect(body).toContain(`{% if ${P}.posts_total > 0 and ${P}.posts_last_30d > 0 and ${P}.posts_last_30d_over_free == 0 %}`)
        expect(body).toContain(`{% if ${P}.posts_to_drafts > 0 %}`)
        expect(body).toContain(`{% if ${P}.scheduled_after_grace > 0 and ${P}.posts_to_drafts == 0 %}`)
        // Strip the conditional paragraphs: no count is printed outside one.
        const unguarded = stripConditionals(body)
        expect(unguarded).not.toMatch(/posts_last_30d|posts_total|scheduled_after_grace|posts_to_drafts|recommended_plan|paused_accounts|kept_accounts|using_since/)
      }
    }
  })

  it('says what the end does to the queue: over-cap posts move to drafts and come back on upgrade', () => {
    for (const email of EMAILS) {
      expect(email.text).toContain('to your drafts. Nothing is deleted: if you upgrade, the ones still ahead go back on the schedule at their original times.')
      expect(email.text).toContain('pasan')
      expect(email.text).toContain('a tus borradores')
      expect(email.text).toContain('so they go out as planned')
    }
    expect(freeGraceEnding.text).toContain(`so on {{ ${P}.grace_ends_on_en }}`)
    expect(freeGraceEndingToday.text).toContain('so tonight')
    expect(freeGraceEndingToday.text).toContain('así que esta noche')
  })

  it('tells someone who used it how, the plan that fits at its prices, and the accounts Free pauses', () => {
    for (const email of EMAILS) {
      for (const body of [email.html, email.text]) {
        expect(body).toContain(`{% if ${P}.posts_total > 0 %}`)
        expect(body).toContain(`since {{ ${P}.using_since_en }}`)
        expect(body).toContain(`desde {{ ${P}.using_since_es }}`)
        expect(body).toContain(`{% if ${P}.founding_offer_active and ${P}.posts_total > 0 %}`)
        expect(body).toContain(`the plan that fits is {{ ${P}.recommended_plan }}: {{ ${P}.recommended_plan_accounts }} accounts`)
        expect(body).toContain(`normally $` + `{{ ${P}.recommended_plan_price_yearly }} a year`)
        expect(body).toContain(`the first year is $` + `{{ ${P}.recommended_plan_price_first_year }}`)
        expect(body).toContain(`{{ ${P}.recommended_plan_price_first_year }} $`)
        expect(body).toContain(`{% if ${P}.accounts_over_free > 0 and ${P}.paused_accounts_en != blank %}`)
        expect(body).toContain(`{{ ${P}.paused_accounts_en }}`)
        expect(body).toContain(`{{ ${P}.paused_accounts_es }}`)
      }
    }
  })

  it('keeps the plain offer for someone who never used it', () => {
    for (const email of EMAILS) {
      expect(email.text).toMatch(/\{% elsif event\.properties\.founding_offer_active %\}Your founding offer ends/)
    }
  })

  it('never writes an em dash', () => {
    for (const email of EMAILS) expect(email.text + email.html + email.subject).not.toContain('\u2014')
  })

  it('prices Pro and Business at the offer, with a button to /billing in each language', () => {
    for (const email of EMAILS) {
      for (const plan of ['builder', 'business'] as const) {
        const yearly = PLANS[plan].yearlyUsd
        expect(email.text).toContain(`$${usd(firstYear(yearly))} for the first year`)
        expect(email.text).not.toContain(`then $${usd(yearly)} a year`)
      }
      expect(email.html).toContain('href="https://antwork.io/billing?utm_source=antwork')
      expect(email.html).toContain('href="https://antwork.io/es/billing?utm_source=antwork')
    }
  })

  it('says Pro, never builder, and has no em dashes', () => {
    for (const email of EMAILS) {
      for (const body of [email.subject, email.html, email.text]) {
        expect(body).not.toMatch(/\bbuilder\b/i)
        expect(body).not.toContain('—')
      }
    }
  })
})

describe('free grace ended email', () => {
  const email = freeGraceEnded

  it('is registered after the last-day notice', () => {
    const keys = LIFECYCLE_EMAILS.map((e) => e.key)
    expect(keys.indexOf('free-grace-ended')).toBe(keys.indexOf('free-grace-ending-today') + 1)
  })

  it('puts each count behind a guard, so a zero prints nothing', () => {
    expect(email.text).toContain(`{% if ${P}.posts_moved_to_drafts > 0 %}`)
    expect(email.text).toContain(`{% if ${P}.posts_kept_scheduled > 0 %}`)
    expect(stripConditionals(email.text)).not.toMatch(/posts_moved_to_drafts|posts_kept_scheduled/)
  })

  it('has no cover (its calendar page showed one fixed date) and sends one button to /billing in each language', () => {
    expect(email.html).not.toContain('/email/heroes/')
    expect(email.html).toContain('href="https://antwork.io/billing?utm_source=antwork')
    expect(email.html).toContain('href="https://antwork.io/es/billing?utm_source=antwork')
  })

  it('pitches no offer and quotes no renewal price', () => {
    for (const body of [email.subject, email.html, email.text]) {
      expect(body).not.toMatch(/founding offer|oferta fundadora|then \$/)
      expect(body).not.toMatch(/\bbuilder\b/i)
      expect(body).not.toContain('—')
    }
  })
})
