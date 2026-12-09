import { emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { bilingualEmail, liquidGreeting, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'testimonial-ask'

const COPY = {
  en: {
    subject: 'One line for me?',
    preheader: 'Reply with one line on what Antwork has done for you.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: 'It has been a week since you upgraded, and your posts have been going out through Antwork since then.',
    ask: 'Could you reply to this email with one line on what Antwork has done for you? Time saved, posting more often, anything at all. One sentence is perfect.',
    quote: 'I read every reply myself, and I will ask you before I quote yours anywhere.',
    close: 'Thank you!',
    reason: 'You get this because you upgraded to a paid Antwork plan a week ago and have published since. It is the only one.',
  },
  es: {
    subject: '¿Una frase para mí?',
    preheader: 'Responde con una frase sobre lo que Antwork ha hecho por ti.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: 'Hace una semana que te pasaste a un plan de pago, y desde entonces tus posts salen con Antwork.',
    ask: '¿Me respondes a este email con una frase sobre lo que Antwork ha hecho por ti? Tiempo ahorrado, publicar más a menudo, lo que sea. Con una frase basta.',
    quote: 'Leo cada respuesta yo mismo, y te preguntaré antes de citar la tuya en ningún sitio.',
    close: '¡Gracias!',
    reason: 'Recibes esto porque te pasaste a un plan de pago de Antwork hace una semana y has publicado desde entonces. Es el único.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      emailText(c.ask),
      emailText(c.quote),
      emailText(c.close, { last: true }),
    ].join('\n'),
    text: [c.greeting, '', c.lead, '', c.ask, '', c.quote, '', c.close].join('\n'),
  }
}

/**
 * A week after someone first pays, and only if they have published since: a
 * short note from Iker asking for one line, by reply, on what Antwork did for
 * them. No link and no form; the reply goes to Iker's inbox (the sender
 * address is his, see `SENDER_NAMES`).
 *
 * Its workflow is {@link TESTIMONIAL_ASK_WORKFLOW}. Not in PostHog yet: the
 * workflow is created there from that definition, then this target becomes its
 * address (`hog_flow_action`, `actionId: 'email_testimonial_ask'`).
 */
export const testimonialAsk: LifecycleEmail = {
  key: 'testimonial-ask',
  name: 'Billing — one line after a week',
  target: { kind: 'unpublished' },
  sender: 'iker',
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}

/** How long after `pro_subscribed` the email goes out. */
export const TESTIMONIAL_ASK_DELAY = '7d'

/**
 * The PostHog workflow that sends {@link testimonialAsk}, in the `hog_flows`
 * API shape (filters only: PostHog compiles the bytecode on save, and the sync
 * writes the email step's content).
 *
 * `pro_subscribed` starts it (captured when a subscription goes live,
 * `src/lib/billing/pro-subscription.ts`). It waits 7 days, then sends only when
 * the person's `last_published_at` (stamped on every `post_published`) is
 * inside those 7 days, which is the same as "published since paying", and they
 * still pay (`is_paying`). Once per person, for good: the run stamps
 * `testimonial_ask_email_at` before the email and the guard exits anyone
 * already stamped, so a later re-subscription does not ask again.
 *
 * Unsubscribed people: `message_category_type: 'marketing'`. Internal and test
 * accounts: `is_internal` plus `filter_test_accounts`. Deleted accounts:
 * `account_disabled`.
 */
export const TESTIMONIAL_ASK_WORKFLOW = {
  name: 'One line after a week',
  description:
    'A week after someone first pays, if they have published since and still pay, Iker asks them to reply with one line on what Antwork did for them. Once per person: the run stamps testimonial_ask_email_at and the guard exits anyone already stamped.',
  trigger: {
    type: 'event',
    filters: {
      events: [
        {
          id: 'pro_subscribed',
          name: 'pro_subscribed',
          type: 'events',
          properties: [{ key: 'is_internal', type: 'event', value: ['true'], operator: 'is_not' }],
        },
      ],
      source: 'events',
      filter_test_accounts: true,
    },
  },
  trigger_masking: null,
  conversion: null,
  exit_condition: 'exit_only_at_end',
  actions: [
    { id: 'trigger', type: 'trigger', name: 'Paid' },
    { id: 'wait_week', type: 'delay', name: 'Wait 7 days', config: { delay_duration: TESTIMONIAL_ASK_DELAY } },
    {
      id: 'skip',
      type: 'conditional_branch',
      name: 'Sent before, account deleted, stopped paying, or no publish this week',
      config: {
        conditions: [
          { filters: { source: 'events', properties: [{ key: 'testimonial_ask_email_at', type: 'person', operator: 'is_set', value: 'is_set' }] } },
          { filters: { source: 'events', properties: [{ key: 'account_disabled', type: 'person', operator: 'exact', value: ['true'] }] } },
          { filters: { source: 'events', properties: [{ key: 'is_paying', type: 'person', operator: 'is_not', value: ['true'] }] } },
          // Relative to the moment the branch runs, which is 7 days after the payment.
          {
            filters: {
              source: 'events',
              properties: [{ key: 'last_published_at', type: 'person', operator: 'is_date_before', value: `-${TESTIMONIAL_ASK_DELAY}` }],
            },
          },
          { filters: { source: 'events', properties: [{ key: 'last_published_at', type: 'person', operator: 'is_not_set', value: 'is_not_set' }] } },
        ],
      },
    },
    {
      id: 'mark_sent',
      type: 'function',
      name: 'Mask: stamp testimonial_ask_email_at',
      config: {
        template_id: 'template-posthog-update-person-properties',
        inputs: {
          distinct_id: { value: '{event.distinct_id}' },
          set_once_properties: { value: { testimonial_ask_email_at: '{now()}' } },
        },
      },
    },
    {
      id: 'email_testimonial_ask',
      type: 'function_email',
      name: 'Email the user',
      filters: { source: 'events', properties: [{ key: 'account_disabled', type: 'person', value: ['true'], operator: 'is_not' }] },
      config: { template_id: 'template-email', message_category_type: 'marketing' },
    },
    { id: 'exit', type: 'exit', name: 'Exit', config: { reason: 'Already asked, not eligible, or sent now' } },
  ],
  edges: [
    { from: 'trigger', to: 'wait_week', type: 'continue' },
    { from: 'wait_week', to: 'skip', type: 'continue' },
    { from: 'skip', to: 'exit', type: 'branch', index: 0 },
    { from: 'skip', to: 'exit', type: 'branch', index: 1 },
    { from: 'skip', to: 'exit', type: 'branch', index: 2 },
    { from: 'skip', to: 'exit', type: 'branch', index: 3 },
    { from: 'skip', to: 'exit', type: 'branch', index: 4 },
    { from: 'skip', to: 'mark_sent', type: 'continue' },
    { from: 'mark_sent', to: 'email_testimonial_ask', type: 'continue' },
    { from: 'email_testimonial_ask', to: 'exit', type: 'continue' },
  ],
} as const
