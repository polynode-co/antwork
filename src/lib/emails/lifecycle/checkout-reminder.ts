import { emailButton, emailText } from '../../email-layout'
import { PAID_PLANS, PAID_PLAN_NAMES, publicPlanId, type PaidPlan } from '../../billing/entitlements'
import type { Locale } from './blocks'
import { bilingualEmail, liquidGreeting, upgradeLink, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'checkout-reminder'

/** What the checkout was opened for (`pro_checkout_started`, `billing/pro-subscription.ts`). */
const PLAN = 'event.properties.plan'
const INTERVAL = 'event.properties.interval'

/** One branch per paid plan; the event carries the internal id (`builder` is Pro). */
const byPlan = (value: (plan: PaidPlan) => string, fallback: string) =>
  PAID_PLANS.map((id, i) => `{% ${i === 0 ? 'if' : 'elsif'} ${PLAN} == '${id}' %}${value(id)}`).join('') +
  `{% else %}${fallback}{% endif %}`

const byInterval = (year: string, month: string) => `{% if ${INTERVAL} == 'year' %}${year}{% else %}${month}{% endif %}`

/**
 * No price and no offer: a discount that was on the checkout may have ended by
 * now. Stripe applies whatever is still open and shows the price.
 */
const COPY = {
  en: {
    subject: `Still thinking about ${byPlan((p) => PAID_PLAN_NAMES[p], 'upgrading')}?`,
    preheader: 'Pick up where you left off, or tell me what stopped you.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `Yesterday you opened the checkout for ${byPlan((p) => PAID_PLAN_NAMES[p], 'a paid plan')}, billed ${byInterval('yearly', 'monthly')}, and did not finish it.`,
    back: 'If you still want it, this button opens the same plan again. You see the price before you pay.',
    cta: `Continue with ${byPlan((p) => PAID_PLAN_NAMES[p], 'your plan')}`,
    ask: 'If not, what stopped you? Reply to this email with one line. I read every reply.',
    reason: 'You get this because you opened the Antwork checkout and did not finish it. It is the only one.',
  },
  es: {
    subject: `¿Sigues pensando en ${byPlan((p) => PAID_PLAN_NAMES[p], 'mejorar tu plan')}?`,
    preheader: 'Retómalo donde lo dejaste o cuéntame qué te frenó.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Ayer abriste el pago de ${byPlan((p) => PAID_PLAN_NAMES[p], 'un plan')}, con facturación ${byInterval('anual', 'mensual')}, y no llegaste a terminarlo.`,
    back: 'Si todavía lo quieres, este botón abre otra vez el mismo plan. Verás el precio antes de pagar.',
    cta: `Seguir con ${byPlan((p) => PAID_PLAN_NAMES[p], 'tu plan')}`,
    ask: 'Si no, ¿qué te frenó? Responde a este correo con una frase. Leo todas las respuestas.',
    reason: 'Recibes esto porque abriste el pago de Antwork y no llegaste a terminarlo. Es el único.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const url = upgradeLink(
    locale,
    { campaign: CAMPAIGN, content: 'checkout' },
    byPlan(publicPlanId, publicPlanId('builder')),
    byInterval('year', 'month')
  )
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      emailText(c.back),
      emailButton(url, c.cta),
      emailText(c.ask, { last: true }),
    ].join('\n'),
    text: [c.greeting, '', c.lead, '', c.back, '', `${c.cta}: ${url}`, '', c.ask].join('\n'),
  }
}

/**
 * A day after someone opened a plan checkout and did not pay: one note from
 * Iker with the way back to the same plan and period, and a question they
 * answer by replying (the sender address is his, see `SENDER_NAMES`).
 *
 * Its workflow is {@link CHECKOUT_REMINDER_WORKFLOW}, created in prd PostHog
 * from that definition on 2027-01-01 as a draft. It sends nothing until Iker
 * enables it there, which comes after a prd deploy has written this copy.
 */
export const checkoutReminder: LifecycleEmail = {
  key: 'checkout-reminder',
  name: 'Billing — checkout not finished',
  target: { kind: 'hog_flow_action', id: '01a2d0ba-c498-0000-5d5f-13c5b0068a42', actionId: 'email_checkout_reminder' },
  sender: 'iker',
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}

/** How long after the last `pro_checkout_started` the email goes out. */
export const CHECKOUT_REMINDER_DELAY = '1d'

/** `plan_tier` values that mean a paid plan, or one given for free (`billing/person-billing.ts`). */
const ON_A_PLAN = [...PAID_PLANS, 'comped', 'lifetime']

/**
 * The PostHog workflow that sends {@link checkoutReminder}, in the `hog_flows`
 * API shape (filters only: PostHog compiles the bytecode on save, and the sync
 * writes the email step's content).
 *
 * Every `pro_checkout_started` starts a run, and a newer one ends the older, so
 * the run that reaches the email is the latest checkout's and carries its plan
 * and period. That is why there is no `trigger_masking`: a mask on
 * `{person.id}` would keep the later checkout out. Once per person, for good:
 * the run stamps `checkout_reminder_email_at` before the email and the guard
 * exits anyone already stamped.
 *
 * Paying (`pro_subscribed`) ends the run at once (`exit_on_conversion`). The
 * guard after the wait asks again from the person as they are at that moment
 * (PostHog reloads the person when a run wakes), and the email step repeats the
 * paying and deleted checks. Unsubscribed people: `message_category_type:
 * 'marketing'`. Internal and test accounts: `is_internal` plus
 * `filter_test_accounts`. Deleted accounts: `account_disabled`.
 */
export const CHECKOUT_REMINDER_WORKFLOW = {
  name: 'Checkout not finished',
  description:
    'A day after someone opens a plan checkout without paying, one email with the way back to the same plan and a question. A newer checkout exits the older run, paying exits it too. Once per person: the run stamps checkout_reminder_email_at and the guard exits anyone already stamped.',
  trigger: {
    type: 'event',
    filters: {
      events: [
        {
          id: 'pro_checkout_started',
          name: 'pro_checkout_started',
          type: 'events',
          properties: [{ key: 'is_internal', type: 'event', value: ['true'], operator: 'is_not' }],
        },
      ],
      source: 'events',
      filter_test_accounts: true,
    },
  },
  trigger_masking: null,
  conversion: {
    events: [{ filters: { events: [{ id: 'pro_subscribed', name: 'pro_subscribed', type: 'events' }], source: 'events' } }],
    filters: [],
    window: '30d',
  },
  exit_condition: 'exit_on_conversion',
  actions: [
    { id: 'trigger', type: 'trigger', name: 'Opened a plan checkout' },
    {
      id: 'wait_day',
      type: 'wait_until_condition',
      name: 'Wait 1 day for a newer checkout',
      config: {
        events: [
          {
            name: 'Opened another checkout',
            filters: { events: [{ id: 'pro_checkout_started', name: 'pro_checkout_started', type: 'events' }], source: 'events' },
          },
        ],
        condition: { filters: null },
        max_wait_duration: CHECKOUT_REMINDER_DELAY,
      },
    },
    {
      id: 'skip',
      type: 'conditional_branch',
      name: 'Sent before, account deleted, or on a plan',
      config: {
        conditions: [
          { filters: { source: 'events', properties: [{ key: 'checkout_reminder_email_at', type: 'person', operator: 'is_set', value: 'is_set' }] } },
          { filters: { source: 'events', properties: [{ key: 'account_disabled', type: 'person', operator: 'exact', value: ['true'] }] } },
          { filters: { source: 'events', properties: [{ key: 'is_paying', type: 'person', operator: 'exact', value: ['true'] }] } },
          { filters: { source: 'events', properties: [{ key: 'plan_tier', type: 'person', operator: 'exact', value: ON_A_PLAN }] } },
        ],
      },
    },
    {
      id: 'mark_sent',
      type: 'function',
      name: 'Mask: stamp checkout_reminder_email_at',
      config: {
        template_id: 'template-posthog-update-person-properties',
        inputs: {
          distinct_id: { value: '{event.distinct_id}' },
          set_once_properties: { value: { checkout_reminder_email_at: '{now()}' } },
        },
      },
    },
    {
      id: 'email_checkout_reminder',
      type: 'function_email',
      name: 'Email the user',
      filters: {
        source: 'events',
        properties: [
          { key: 'account_disabled', type: 'person', value: ['true'], operator: 'is_not' },
          { key: 'is_paying', type: 'person', value: ['true'], operator: 'is_not' },
        ],
      },
      config: { template_id: 'template-email', message_category_type: 'marketing' },
    },
    { id: 'exit', type: 'exit', name: 'Exit', config: { reason: 'Newer checkout, on a plan, already sent, or sent now' } },
  ],
  edges: [
    { from: 'trigger', to: 'wait_day', type: 'continue' },
    // A newer checkout: its own run carries on, this one ends.
    { from: 'wait_day', to: 'exit', type: 'branch', index: 0 },
    { from: 'wait_day', to: 'skip', type: 'continue' },
    { from: 'skip', to: 'exit', type: 'branch', index: 0 },
    { from: 'skip', to: 'exit', type: 'branch', index: 1 },
    { from: 'skip', to: 'exit', type: 'branch', index: 2 },
    { from: 'skip', to: 'exit', type: 'branch', index: 3 },
    { from: 'skip', to: 'mark_sent', type: 'continue' },
    { from: 'mark_sent', to: 'email_checkout_reminder', type: 'continue' },
    { from: 'email_checkout_reminder', to: 'exit', type: 'continue' },
  ],
} as const
