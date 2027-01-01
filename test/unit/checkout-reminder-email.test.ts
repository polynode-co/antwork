import { LIFECYCLE_EMAILS } from '@/lib/emails/lifecycle'
import { CHECKOUT_REMINDER_WORKFLOW, checkoutReminder } from '@/lib/emails/lifecycle/checkout-reminder'
import { PAID_PLANS, PAID_PLAN_NAMES, parsePaidPlan } from '@/lib/billing/entitlements'
import { pricingStartStep } from '@/lib/billing/pricing-start'
import { EVENTS } from '@/lib/events'
import { renderLiquid, visibleText } from '../utils/liquid'

/**
 * The one reminder a day after an unfinished checkout: its copy and link, and a
 * dry run of its workflow graph over timelines of checkouts and payments.
 */

type Props = Record<string, unknown>
interface PropertyFilter {
  key: string
  type: string
  operator: string
  value: unknown
}
/** Something that happened `hour` hours in. `set` changes the person, as `$set` does. */
interface Happening {
  hour: number
  event?: string
  props?: Props
  set?: Props
}

const flow = CHECKOUT_REMINDER_WORKFLOW
const actions = new Map<string, (typeof flow.actions)[number]>(flow.actions.map((a) => [a.id, a]))

const checkout = (hour: number, plan = 'builder', interval = 'month', internal = false): Happening => ({
  hour,
  event: EVENTS.PRO_CHECKOUT_STARTED,
  props: { plan, interval, is_internal: internal },
})
/** What `syncProSubscription` captures when the subscription goes live. */
const paid = (hour: number): Happening => ({ hour, event: EVENTS.PRO_SUBSCRIBED, set: { is_paying: true, plan_tier: 'builder' } })

function matches(filters: readonly PropertyFilter[], event: Props, person: Props): boolean {
  return filters.every((f) => {
    const v = (f.type === 'person' ? person : event)[f.key]
    const values = Array.isArray(f.value) ? f.value.map(String) : [String(f.value)]
    switch (f.operator) {
      case 'is_not':
        return !values.includes(String(v))
      case 'exact':
        return values.includes(String(v))
      case 'is_set':
        return v !== undefined && v !== null
      default:
        throw new Error(`operator ${f.operator} not simulated`)
    }
  })
}

function next(from: string, branch?: number): string {
  const edge = flow.edges.find((e) =>
    branch === undefined ? e.from === from && e.type === 'continue' : e.from === from && 'index' in e && e.index === branch
  )
  if (!edge) throw new Error(`no edge from ${from}`)
  return edge.to
}

/**
 * Runs the workflow the way PostHog would: each matching event starts a run,
 * the wait ends it on the event it waits for, the conversion event ends it
 * wherever it is, and a run that outlasts the wait goes on with the person as
 * they are at that hour. Returns what was emailed: when, and for which checkout.
 */
function dryRun(happenings: Happening[], person: Props = {}): Array<{ hour: number; plan: unknown; interval: unknown }> {
  const trigger = flow.trigger.filters.events[0]
  const wait = actions.get(next('trigger'))!
  if (wait.type !== 'wait_until_condition') throw new Error('wait step moved')
  const waitHours = Number(wait.config.max_wait_duration.replace('d', '')) * 24
  const ends = [
    ...wait.config.events.map((e) => e.filters.events[0].id as string),
    ...(flow.exit_condition === 'exit_on_conversion' ? flow.conversion.events.map((e) => e.filters.events[0].id as string) : []),
  ]
  const timeline = [...happenings].sort((a, b) => a.hour - b.hour)
  const sent: Array<{ hour: number; plan: unknown; interval: unknown }> = []
  const stamped: Props = {}
  for (const start of timeline) {
    if (start.event !== trigger.id || !matches(trigger.properties, start.props ?? {}, person)) continue
    const wakes = start.hour + waitHours
    if (timeline.some((h) => h.event && ends.includes(h.event) && h.hour > start.hour && h.hour <= wakes)) continue
    const now: Props = { ...person, ...stamped }
    for (const h of timeline) if (h.hour <= wakes) Object.assign(now, h.set)
    let at = next(wait.id)
    while (at !== 'exit') {
      const step = actions.get(at)!
      if (step.type === 'conditional_branch') {
        const hit = step.config.conditions.findIndex((c) => matches(c.filters.properties, start.props ?? {}, now))
        at = hit >= 0 ? next(at, hit) : next(at)
      } else if (step.type === 'function') {
        for (const key of Object.keys(step.config.inputs.set_once_properties.value)) stamped[key] ??= wakes
        at = next(at)
      } else if (step.type === 'function_email') {
        if (matches(step.filters.properties, start.props ?? {}, now)) {
          sent.push({ hour: wakes, plan: start.props?.plan, interval: start.props?.interval })
        }
        at = next(at)
      } else {
        throw new Error(`unexpected step ${step.type}`)
      }
    }
  }
  return sent
}

describe('checkout reminder workflow (dry run)', () => {
  it('emails 24 hours after a checkout nobody finished', () => {
    expect(dryRun([checkout(0)])).toEqual([{ hour: 24, plan: 'builder', interval: 'month' }])
  })

  it('does not email someone who paid in the meantime, even in the last minutes', () => {
    expect(dryRun([checkout(0), paid(0.1)])).toEqual([])
    expect(dryRun([checkout(0), paid(23.9)])).toEqual([])
  })

  it('reads the plan at send time: paid, comped or lifetime without the event', () => {
    expect(dryRun([checkout(0), { hour: 20, set: { is_paying: true } }])).toEqual([])
    for (const tier of [...PAID_PLANS, 'comped', 'lifetime']) {
      expect(dryRun([checkout(0), { hour: 20, set: { plan_tier: tier } }])).toEqual([])
    }
  })

  it('still emails someone on the trial, on Free, or back on Free after a plan', () => {
    for (const person of [{ plan_tier: 'trial', is_paying: false }, { plan_tier: 'free', is_paying: false }, {}]) {
      expect(dryRun([checkout(0)], person)).toHaveLength(1)
    }
  })

  it('does not email an account disabled while it waited, or an internal one', () => {
    expect(dryRun([checkout(0), { hour: 23, set: { account_disabled: true } }])).toEqual([])
    expect(dryRun([checkout(0, 'builder', 'month', true)])).toEqual([])
    expect(flow.trigger.filters.filter_test_accounts).toBe(true)
  })

  it('several checkouts: one email, a day after the latest, for the latest', () => {
    expect(dryRun([checkout(0, 'builder', 'month'), checkout(2, 'business', 'month'), checkout(5, 'scale', 'year')])).toEqual([
      { hour: 29, plan: 'scale', interval: 'year' },
    ])
  })

  it('once per person, for good: a checkout after the email sends nothing', () => {
    expect(dryRun([checkout(0), checkout(25), checkout(2000, 'business', 'year')])).toHaveLength(1)
    // A mask would drop the later checkout, which is the one to use.
    expect(flow.trigger_masking).toBeNull()
  })

  it('stamps the person right before the email, and sends as marketing so unsubscribes are honoured', () => {
    expect(next('mark_sent')).toBe('email_checkout_reminder')
    const email = actions.get('email_checkout_reminder')!
    expect(email.type === 'function_email' && email.config.message_category_type).toBe('marketing')
    for (const locale of ['en', 'es'] as const) {
      expect(renderLiquid(checkoutReminder.text, {}, locale)).toContain('[unsubscribe_url]')
      expect(renderLiquid(checkoutReminder.html, {}, locale)).toContain('href="[unsubscribe_url]"')
    }
  })

  it('every step leads somewhere', () => {
    for (const edge of flow.edges) {
      expect(actions.has(edge.from)).toBe(true)
      expect(actions.has(edge.to)).toBe(true)
    }
    const branch = actions.get('skip')!
    if (branch.type !== 'conditional_branch') throw new Error('branch moved')
    branch.config.conditions.forEach((_, i) => expect(next('skip', i)).toBe('exit'))
  })
})

describe('checkout reminder email', () => {
  const read = (locale: 'en' | 'es', props: Props, person: Props = { name: 'Ana García' }) => {
    const fill = (template: string) => renderLiquid(template, props, locale, person)
    const html = fill(checkoutReminder.html)
    return {
      subject: fill(checkoutReminder.subject),
      preheader: fill(checkoutReminder.preheader),
      seen: visibleText(html),
      text: fill(checkoutReminder.text),
      links: [...html.matchAll(/href="([^"]*\/pricing[^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&')),
    }
  }

  it('is registered, from Iker, and targets the email step of its workflow', () => {
    expect(LIFECYCLE_EMAILS).toContain(checkoutReminder)
    expect(checkoutReminder.target).toEqual({
      kind: 'hog_flow_action',
      id: '01a2d0ba-c498-0000-5d5f-13c5b0068a42',
      actionId: 'email_checkout_reminder',
    })
    // The step the sync writes is the one the workflow definition sends from.
    expect(checkoutReminder.target.kind === 'hog_flow_action' && actions.get(checkoutReminder.target.actionId)?.type).toBe('function_email')
    expect(checkoutReminder.sender).toBe('iker')
  })

  const cases = (['en', 'es'] as const).flatMap((locale) =>
    PAID_PLANS.flatMap((plan) => (['month', 'year'] as const).map((interval) => [locale, plan, interval] as const))
  )

  it.each(cases)('%s, %s, %s: names the plan and links back to the same checkout', (locale, plan, interval) => {
    const mail = read(locale, { plan, interval })
    const name = PAID_PLAN_NAMES[plan]
    const words = { en: { month: 'monthly', year: 'yearly' }, es: { month: 'mensual', year: 'anual' } }
    expect(mail.subject).toBe(locale === 'es' ? `¿Sigues pensando en ${name}?` : `Still thinking about ${name}?`)
    for (const body of [mail.seen, mail.text]) {
      expect(body).toContain(locale === 'es' ? 'Hola Ana,' : 'Hi Ana,')
      expect(body).toContain(name)
      expect(body).toContain(words[locale][interval])
      expect(body).not.toMatch(/<strong>|{[{%]/)
    }

    expect(mail.links).toHaveLength(1)
    expect(mail.text).toContain(mail.links[0])
    const url = new URL(mail.links[0])
    expect(url.pathname).toBe(locale === 'es' ? '/es/pricing' : '/pricing')
    expect(parsePaidPlan(url.searchParams.get('start'))).toBe(plan)
    expect(url.searchParams.get('interval')).toBe(interval)
    expect(Object.fromEntries([...url.searchParams].filter(([k]) => k.startsWith('utm_')))).toEqual({
      utm_source: 'antwork',
      utm_medium: 'email',
      utm_campaign: 'checkout-reminder',
      utm_content: 'checkout',
    })
    // A reader who does not pay yet goes straight to Stripe, trial still open or not.
    expect(
      pricingStartStep({
        cameFromSignIn: false,
        newAccount: false,
        wantsTrial: url.searchParams.get('trial') === '1',
        canTrial: true,
        paying: false,
        interval: url.searchParams.get('interval'),
      })
    ).toBe('checkout')
  })

  it('asks what stopped them, to answer by replying', () => {
    expect(read('en', { plan: 'builder', interval: 'month' }).text).toMatch(/what stopped you\? Reply to this email/)
    expect(read('es', { plan: 'builder', interval: 'month' }).text).toMatch(/¿qué te frenó\? Responde a este correo/)
  })

  it.each(['en', 'es'] as const)('%s: promises no price, discount or deadline, whatever was on the checkout', (locale) => {
    const mail = read(locale, { plan: 'builder', interval: 'year', offer: 'holiday_yearly', holiday_offer: true, currency: 'eur' })
    for (const part of [mail.subject, mail.preheader, mail.seen, mail.text]) {
      expect(part).not.toMatch(/[$€%]|discount|offer|descuento|oferta/i)
    }
  })

  it.each(['en', 'es'] as const)('%s: still reads as a sentence, with a working link, for a plan it does not know', (locale) => {
    const mail = read(locale, { plan: 'retired' })
    expect(mail.subject).toBe(locale === 'es' ? '¿Sigues pensando en mejorar tu plan?' : 'Still thinking about upgrading?')
    expect(mail.links[0]).toContain('?start=pro&interval=month&')
  })
})
