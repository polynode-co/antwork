import { LIFECYCLE_EMAILS } from '@/lib/emails/lifecycle'
import { planCancelConfirmed } from '@/lib/emails/lifecycle/plan-cancel-confirmed'
import { planEnding } from '@/lib/emails/lifecycle/plan-ending'
import { planEnded } from '@/lib/emails/lifecycle/plan-ended'
import { planOnlyItems } from '@/lib/emails/lifecycle/plan-ending-copy'
import { PAID_PLANS, PLANS } from '@/lib/billing/entitlements'

/**
 * The three cancellation emails (#3394): sent from the billing sender, both
 * languages, the keep-plan link to the plan page (never an action in a
 * link), and only true things about Free, every figure from `PLANS`.
 */
const EMAILS = [planCancelConfirmed, planEnding, planEnded]

describe('cancellation emails', () => {
  it('are registered, from Antwork Billing, each into its own draft workflow\'s email step', () => {
    for (const email of EMAILS) {
      expect(LIFECYCLE_EMAILS).toContain(email)
      expect(email.sender).toBe('billing')
      expect(email.target.kind).toBe('hog_flow_action')
    }
    expect(new Set(EMAILS.map((e) => (e.target as { id: string }).id)).size).toBe(3)
    expect(EMAILS.map((e) => e.name)).toEqual([
      'Billing · cancellation confirmed',
      'Billing · plan ending (3 days before)',
      'Billing · plan ended',
    ])
  })

  it('branch on the reader\'s language, with Free\'s figures from PLANS', () => {
    const free = `${PLANS.free.accounts} accounts and ${PLANS.free.postsPerMonth} posts a month`
    const gratis = `${PLANS.free.accounts} cuentas y ${PLANS.free.postsPerMonth} posts al mes`
    for (const email of EMAILS) {
      expect(email.subject).toContain("{% if person.properties.locale == 'es' %}")
      expect(email.html).toContain(free)
      expect(email.html).toContain(gratis)
      expect(email.html).not.toContain('al el plan')
      expect(email.html).not.toContain('en el el plan')
    }
  })

  it('keep the plan through the plan page, in the reader\'s language', () => {
    for (const email of [planCancelConfirmed, planEnding]) {
      expect(email.html).toContain('href="https://antwork.io/billing?utm_source=antwork')
      expect(email.html).toContain('href="https://antwork.io/es/billing?utm_source=antwork')
      expect(email.html).toContain('Keep {{ event.properties.plan_name }}')
      expect(email.text).toContain('Mantener {{ event.properties.plan_name }}: https://antwork.io/es/billing?')
    }
  })

  it('name the end on the reader\'s clock, never as "in N days"', () => {
    for (const email of [planCancelConfirmed, planEnding]) {
      expect(email.html).toContain('{{ event.properties.end_at_en }}')
      expect(email.html).toContain('{{ event.properties.end_at_es }}')
      expect(email.html).not.toContain('days_left')
    }
  })

  it('warn about the accounts that pause and the posts on them only when there are some', () => {
    for (const email of [planCancelConfirmed, planEnding]) {
      expect(email.html).toContain('{% if event.properties.accounts_over_free > 0 %}')
    }
    expect(planEnding.html).toContain('{% if event.properties.posts_last_30d_over_free > 0 %}')
  })

  it('say how many queued posts the end moves to drafts, and that keeping the plan moves none (#3399)', () => {
    for (const email of [planCancelConfirmed, planEnding]) {
      expect(email.html).toContain('{% if event.properties.posts_to_drafts > 0 %}')
      expect(email.html).toContain('{{ event.properties.posts_to_drafts }} of your scheduled posts go{% endif %} back to drafts</strong>')
      expect(email.html).toContain('{{ event.properties.posts_to_drafts }} de tus posts programados vuelven{% endif %} a borradores</strong>')
      // Why, from the drop's plan: over Free's month, or on an account that pauses.
      expect(email.html).toContain('{{ event.properties.posts_to_drafts_over_cap }}')
      expect(email.html).toContain('{{ event.properties.posts_to_drafts_paused }}')
      expect(email.html).toContain('Keep {{ event.properties.plan_name }} and none of them move')
      expect(email.html).toContain('Si mantienes {{ event.properties.plan_name }}, no se mueve ninguno')
      // The old line said posts on paused accounts stay scheduled and fail; they move now.
      expect(email.html).not.toContain("won't go out unless")
    }
    // Only the confirmation says how many stay: the 3-day notice lists them under "What stays".
    expect(planCancelConfirmed.html).toContain('{% if event.properties.scheduled_kept_after_end > 0 %} {{ event.properties.scheduled_kept_after_end }}')
    expect(planCancelConfirmed.html).toContain('stay{% endif %} scheduled.')
    expect(planEnding.html).not.toContain('stay{% endif %} scheduled.')
    expect(planEnding.html).toContain(
      '{% if event.properties.accounts_over_free > 0 or event.properties.posts_to_drafts > 0 or event.properties.posts_last_30d_over_free > 0 %}'
    )
  })

  it('say how many queued posts the end moved to drafts, and that coming back restores them (#3399)', () => {
    expect(planEnded.html).toContain('{% if event.properties.posts_moved_to_drafts > 0 %}')
    expect(planEnded.html).toContain('{{ event.properties.posts_moved_to_drafts }} scheduled posts went{% endif %} back to drafts</strong>')
    expect(planEnded.html).toContain('{{ event.properties.posts_moved_to_drafts }} posts programados volvieron{% endif %} a borradores</strong>')
    expect(planEnded.html).toContain('{{ event.properties.posts_moved_over_cap }}')
    expect(planEnded.html).toContain('the ones still ahead go back on schedule')
    expect(planEnded.html).not.toContain('posts scheduled on them will not go out')
    expect(planEnded.text).toContain('back to drafts')
  })

  it('list what each paid plan has that Free does not, chosen by the event\'s plan', () => {
    for (const email of [planEnding, planEnded]) {
      for (const plan of PAID_PLANS.slice(1)) expect(email.html).toContain(`{% if event.properties.plan == '${plan}' %}`)
    }
    expect(planOnlyItems('en', 'builder')).toEqual(
      expect.arrayContaining(['analytics on every post', 'recurring posts', 'teammates'])
    )
    expect(planOnlyItems('en', 'builder')).not.toContain('approvals')
    expect(planOnlyItems('en', 'agency')).toEqual(expect.arrayContaining(['approvals', 'client links', 'client reports']))
    expect(planOnlyItems('es', 'agency')).toHaveLength(planOnlyItems('en', 'agency').length)
  })

  it('bring an ended plan back through Checkout, at the plan and period they had', () => {
    expect(planEnded.html).toContain(
      'href="https://antwork.io/pricing?start={{ event.properties.plan_id }}&amp;interval={{ event.properties.checkout_interval }}&amp;utm_source=antwork'
    )
    expect(planEnded.html).toContain('href="https://antwork.io/es/pricing?start={{ event.properties.plan_id }}')
  })
})
