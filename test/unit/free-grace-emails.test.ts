import { freeGraceEnding } from '@/lib/emails/lifecycle/free-grace-ending'
import { freeGraceEndingToday } from '@/lib/emails/lifecycle/free-grace-ending-today'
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
const BLOCK = /{% if [^%]*%}[\s\S]*?{% endif %}/g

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
        expect(body).toContain(`{% if ${P}.posts_last_30d_over_free > 0 %}`)
        expect(body).toContain(`{% if ${P}.posts_last_30d > 0 and ${P}.posts_last_30d_over_free == 0 %}`)
        expect(body).toContain(`{% if ${P}.scheduled_over_free > 0 %}`)
        expect(body).toContain(`{% if ${P}.scheduled_after_grace > 0 and ${P}.scheduled_over_free == 0 %}`)
        // Strip the conditional paragraphs: no count is printed outside one.
        const unguarded = body.replace(BLOCK, '')
        expect(unguarded).not.toMatch(/posts_last_30d|scheduled_after_grace|scheduled_over_free/)
      }
    }
  })

  it('says queued posts still go out, never that they move to drafts', () => {
    for (const email of EMAILS) {
      expect(email.text).toContain('They still go out as planned')
      expect(email.text).toContain('Se publican igual')
      expect(email.text.toLowerCase()).not.toContain('draft')
    }
  })

  it('prices Pro and Business at the offer, with a button to /billing in each language', () => {
    for (const email of EMAILS) {
      for (const plan of ['builder', 'business'] as const) {
        const yearly = PLANS[plan].yearlyUsd
        expect(email.text).toContain(`$${usd(firstYear(yearly))} for the first year (then $${usd(yearly)} a year)`)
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
