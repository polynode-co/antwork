import { emailHeading, emailMetaRow, emailPanel, emailText } from '../../email-layout'
import { fillSlots, lifecycleHtml } from './shell'
import type { LifecycleEmail } from './types'

/**
 * The internal alert to Iker on a failed renewal (`payment_failed`) or a
 * recovery (`subscription_changed` with `reason: recovered`). Not sent to
 * customers.
 *
 * Plan and status come from the event first: on the plans model
 * `payment_failed` carries `plan_name`, `status` and `grace_ends_at`
 * (`billing-analytics.ts` `capturePaymentFailed`) and never `$set`s the
 * person, so a person property alone read "?". The person's properties stay
 * as the fallback for the legacy model and the recovery event.
 *
 * What happens next is stated without a day count: the grace is
 * `PAST_DUE_GRACE_DAYS` from the first failure and its end rides the event;
 * how many times Stripe retries and what it does after the last retry is a
 * Stripe Dashboard setting, not this code.
 */
const FAILED = "event.event == 'payment_failed'"
const CUSTOMER = '{{ person.properties.email | default: event.distinct_id }}'
const PLAN =
  "{{ event.properties.plan_name | default: event.properties.plan | default: person.properties.plan | default: '?' }}"
const STATUS =
  "{{ event.properties.status | default: event.properties.subscription_status | default: person.properties.subscription_status | default: '?' }}"
const GRACE_END = '{{ event.properties.grace_ends_at | date: "%B %-d, %Y %H:%M UTC" }}'
const WHEN = '{{ event.timestamp }}'
const STRIPE_URL = 'https://dashboard.stripe.com/search?query={{ person.properties.email | url_encode }}'
/** `project.url` is a PostHog workflow global: this project's page, so no id is written here. */
const POSTHOG_URL = '{{ project.url }}/person/{{ event.distinct_id | url_encode }}'

const SUBJECT = `{% if ${FAILED} %}Payment failed{% else %}Payment recovered{% endif %}: ${CUSTOMER} (${PLAN})`
const TITLE = `{% if ${FAILED} %}A renewal payment failed{% else %}A failed payment recovered{% endif %}`

const NEXT_GRACE = `The plan stays on until the grace ends, ${GRACE_END}. If it is still unpaid then, the account drops to Free's limits: accounts above Free's pause, nothing is deleted, and paying restores the plan.`
const NEXT_NO_GRACE = "The plan stays on through the grace period from the first failure. If it is still unpaid then, the account drops to Free's limits: accounts above Free's pause, nothing is deleted, and paying restores the plan."
const NEXT_STRIPE =
  'Stripe retries the card on its own schedule and can email the customer a link to update it. What Stripe does after its last retry (cancel the subscription or leave it unpaid) is the retry setting in the Stripe Dashboard.'

const NEXT_HTML = `{% if ${FAILED} %}${emailText(
  `{% if event.properties.grace_ends_at %}${NEXT_GRACE}{% else %}${NEXT_NO_GRACE}{% endif %}`
)}${emailText(NEXT_STRIPE)}{% endif %}`

const LINKS_HTML = emailText(
  `<a href="${STRIPE_URL}" style="color:inherit;">Open in Stripe</a> &middot; <a href="${POSTHOG_URL}" style="color:inherit;">Open in PostHog</a>`,
  { last: true }
)

const html = fillSlots(
  lifecycleHtml(
    'PREHEADERSLOT',
    [
      emailHeading(TITLE),
      emailPanel(
        emailMetaRow('Customer', CUSTOMER) +
          emailMetaRow('Plan', PLAN) +
          emailMetaRow('Status now', STATUS) +
          `{% if event.properties.grace_ends_at %}${emailMetaRow('Grace ends', GRACE_END)}{% endif %}` +
          emailMetaRow('When', WHEN)
      ),
      NEXT_HTML,
      LINKS_HTML,
    ].join('\n')
  ),
  // The shell escapes the preheader, which would mangle the Liquid quotes.
  { PREHEADERSLOT: SUBJECT }
)

const text = [
  `${TITLE}.`,
  '',
  `Customer: ${CUSTOMER}`,
  `Plan: ${PLAN}`,
  `Status now: ${STATUS}`,
  `{% if event.properties.grace_ends_at %}Grace ends: ${GRACE_END}\n{% endif %}When: ${WHEN}`,
  `{% if ${FAILED} %}\n{% if event.properties.grace_ends_at %}${NEXT_GRACE}{% else %}${NEXT_NO_GRACE}{% endif %}\n\n${NEXT_STRIPE}\n{% endif %}`,
  `Stripe: ${STRIPE_URL}`,
  `PostHog: ${POSTHOG_URL}`,
].join('\n')

/** The step `email_iker` of the PostHog workflow "Internal · payment failed or recovered". */
export const paymentAlert: LifecycleEmail = {
  sender: 'antwork',
  key: 'payment-alert',
  name: 'Internal · payment failed or recovered (to Iker)',
  target: {
    kind: 'hog_flow_action',
    id: '01a25f31-2ea3-0000-81e2-0479cf42c4c4',
    actionId: 'email_iker',
  },
  subject: SUBJECT,
  preheader: SUBJECT,
  html,
  text,
}
