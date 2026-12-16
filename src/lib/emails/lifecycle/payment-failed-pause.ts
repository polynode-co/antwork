import { emailButton, emailEyebrow, emailHeading, emailText } from '../../email-layout'
import { emailButtonWith } from '../parts'
import { type Locale } from './blocks'
import { P, PLAN, keepPlanLink } from './plan-ending-copy'
import { bilingualEmail, homeLink, type LocalizedEmail } from './shell'
import { plainText } from './trial-copy'
import type { LifecycleEmail, LifecycleWorkflow } from './types'

/**
 * What a failed renewal says after the three dunning emails
 * (`payment-failed.ts`, `payment-failed-reminders.ts`), when something
 * actually changes:
 *
 * - **Accounts paused** (`past_due_accounts_paused`, `billing/past-due-sweep.ts`):
 *   the 7-day grace ended unpaid, the accounts above Free's were paused and
 *   their scheduled posts held as drafts. Once per failure.
 * - **You're back** (`payment_recovered` with `after_pause: true`,
 *   `syncProSubscription`): a retry or a new card paid it after that email.
 *   A payment inside the grace sends nothing: nothing was paused.
 * - **Plan ended** (`subscription_ended_unpaid`, `syncProSubscription`):
 *   Stripe cancelled the plan after its last retry. The account is on Free.
 *
 * What comes back on a payment is `restoreTrialHeldPosts`: the accounts
 * unpause, and each held draft whose time is still ahead is scheduled again;
 * one whose time passed while paused stays a draft. The copy says exactly that.
 */

interface Copy {
  subject: string
  preheader: string
  eyebrow: string
  title: string
  lead: string
  then: string
  cta: string
  alt?: string
  human: string
  reason: string
}

const HUMAN = {
  en: 'Something wrong with the charge? Reply to this email. It goes to Iker, who reads every one.',
  es: '¿Algo raro con el cobro? Responde a este correo. Le llega a Iker, que los lee todos.',
}

const BILLING_ALT = {
  en: `Or open Plan &amp; billing: <a href="KEEPLINK" style="color:inherit;">antwork.io/billing</a>`,
  es: `O abre Plan y facturación: <a href="KEEPLINK" style="color:inherit;">antwork.io/billing</a>`,
}

const PAUSED: Record<Locale, Copy> = {
  en: {
    subject: `Some of your accounts are paused: update your card to bring ${PLAN} back`,
    preheader: 'Your scheduled posts are saved as drafts. Nothing is deleted.',
    eyebrow: 'Billing · Accounts paused',
    title: "We've paused some of your accounts",
    lead: `Your ${PLAN} payment still hasn't gone through, so your account is on Free's limits for now: the accounts above Free's are paused, and the posts scheduled on them are saved as drafts. Nothing is deleted.`,
    then: `We keep retrying the card. Update it and ${PLAN} comes back: the accounts unpause, and drafts whose time is still ahead go back on the schedule.`,
    cta: 'Update card and pay',
    alt: BILLING_ALT.en,
    human: HUMAN.en,
    reason: 'You get this because a payment for your Antwork plan is still unpaid.',
  },
  es: {
    subject: `Algunas de tus cuentas están en pausa: actualiza tu tarjeta para recuperar ${PLAN}`,
    preheader: 'Tus posts programados están guardados como borradores. No se borra nada.',
    eyebrow: 'Facturación · Cuentas en pausa',
    title: 'Hemos pausado algunas de tus cuentas',
    lead: `Tu pago de ${PLAN} todavía no se ha completado, así que por ahora tu cuenta tiene los límites del plan Free: las cuentas por encima de las del plan Free están en pausa, y los posts programados en ellas se han guardado como borradores. No se borra nada.`,
    then: `Seguimos reintentando el cobro. Actualiza la tarjeta y ${PLAN} vuelve: las cuentas se reactivan y los borradores cuya hora aún no ha pasado vuelven a programarse.`,
    cta: 'Actualizar tarjeta y pagar',
    alt: BILLING_ALT.es,
    human: HUMAN.es,
    reason: 'Recibes esto porque un pago de tu plan de Antwork sigue pendiente.',
  },
}

const BACK: Record<Locale, Copy> = {
  en: {
    subject: `You're back on ${PLAN}`,
    preheader: 'Your payment went through and your accounts are active again.',
    eyebrow: 'Billing · Payment received',
    title: `Payment received: ${PLAN} is back`,
    lead: 'Thanks, your payment went through. The paused accounts are active again.',
    then: 'Posts we saved as drafts whose time is still ahead are back on the schedule. Any whose time passed while your accounts were paused are still in your drafts, ready to reschedule.',
    cta: 'Open your posts',
    human: 'Anything missing? Reply to this email. It goes to Iker, who reads every one.',
    reason: 'You get this because a late payment for your Antwork plan went through.',
  },
  es: {
    subject: `Ya vuelves a tener ${PLAN}`,
    preheader: 'Tu pago se ha completado y tus cuentas vuelven a estar activas.',
    eyebrow: 'Facturación · Pago recibido',
    title: `Pago recibido: ${PLAN} ha vuelto`,
    lead: 'Gracias, tu pago se ha completado. Las cuentas en pausa vuelven a estar activas.',
    then: 'Los posts que guardamos como borradores y cuya hora aún no ha pasado vuelven a estar programados. Los que tenían una hora que pasó mientras las cuentas estaban en pausa siguen en tus borradores, listos para reprogramar.',
    cta: 'Abrir tus posts',
    human: '¿Falta algo? Responde a este correo. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque se ha completado un pago pendiente de tu plan de Antwork.',
  },
}

const ENDED: Record<Locale, Copy> = {
  en: {
    subject: `Your ${PLAN} plan has ended`,
    preheader: "We couldn't collect the payment, so you're on Free now. Nothing is deleted.",
    eyebrow: 'Billing · Plan ended',
    title: `Your ${PLAN} plan has ended`,
    lead: `We tried the card several times and couldn't collect the payment for ${PLAN}, so the subscription was cancelled and your account is on Free now.`,
    then: "The accounts above Free's stay paused, with their scheduled posts saved as drafts. Nothing is deleted: choose a plan again and they come back.",
    cta: 'Choose a plan',
    human: HUMAN.en,
    reason: 'You get this because your Antwork plan ended after a failed payment.',
  },
  es: {
    subject: `Tu plan ${PLAN} ha terminado`,
    preheader: 'No hemos podido cobrar el pago, así que ahora estás en el plan Free. No se borra nada.',
    eyebrow: 'Facturación · Plan terminado',
    title: `Tu plan ${PLAN} ha terminado`,
    lead: `Intentamos cobrar ${PLAN} en tu tarjeta varias veces sin éxito, así que la suscripción se ha cancelado y tu cuenta está ahora en el plan Free.`,
    then: 'Las cuentas por encima de las del plan Free siguen en pausa, con sus posts programados guardados como borradores. No se borra nada: elige un plan de nuevo y vuelven.',
    cta: 'Elegir un plan',
    human: HUMAN.es,
    reason: 'Recibes esto porque tu plan de Antwork terminó tras un pago fallido.',
  },
}

const UPDATE_CARD = `{{ ${P}.billing_update_url }}`

function render(copy: Record<Locale, Copy>, campaign: string, href: (locale: Locale) => string, locale: Locale): LocalizedEmail {
  const c = copy[locale]
  const billing = keepPlanLink(locale, { campaign, content: 'billing' })
  const button = emailButton(href(locale), c.cta)
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.title),
      emailText(c.lead),
      emailText(c.then),
      c.alt ? emailButtonWith(button, c.alt.replace('KEEPLINK', billing)) : button,
    ].join('\n'),
    text: plainText([c.title, '', c.lead, '', c.then, '', `${c.cta}: ${href(locale)}`].join('\n')),
  }
}

/** A trigger on `event` (with `properties`), masked on `hash` for `ttl` seconds. */
function trigger(
  event: string,
  properties: Array<{ key: string; type: string; value: unknown; operator: string }>,
  hash: string,
  ttl: number
): LifecycleWorkflow {
  return {
    trigger: {
      type: 'event',
      filters: {
        events: [
          {
            id: event,
            name: event,
            type: 'events',
            properties: [...properties, { key: 'is_internal', type: 'event', value: ['true'], operator: 'is_not' }],
          },
        ],
        source: 'events',
        filter_test_accounts: true,
      },
    },
    trigger_masking: { hash, ttl, threshold: null },
  }
}

function email(
  key: string,
  name: string,
  copy: Record<Locale, Copy>,
  href: (locale: Locale) => string,
  workflow: LifecycleWorkflow,
  target: LifecycleEmail['target']
): LifecycleEmail {
  return {
    key,
    name,
    target,
    workflow,
    sender: 'billing',
    ...bilingualEmail(
      { en: render(copy, key, href, 'en'), es: render(copy, key, href, 'es') },
      { campaign: key, kind: 'system', human: { en: copy.en.human, es: copy.es.human } }
    ),
  }
}

const DAY_S = 86_400

/** On `past_due_accounts_paused`: the grace ended unpaid. Masked per person for a week on top of the sweep's latch. */
export const paymentFailedPaused = email(
  'payment-failed-paused',
  'Billing · payment failed (accounts paused)',
  PAUSED,
  () => UPDATE_CARD,
  trigger('past_due_accounts_paused', [], '{person.id}', 7 * DAY_S),
  // A draft workflow in PostHog, created 2026-12-16; Iker enables it.
  { kind: 'hog_flow_action', id: '01a280b0-ce0b-0000-3e54-2a82ee235ea3', actionId: 'email_payment_failed_paused' }
)

/** On `payment_recovered` with `after_pause`: paid after the pause email. */
export const paymentFailedBack = email(
  'payment-failed-back',
  'Billing · payment recovered after the pause',
  BACK,
  (locale) => homeLink(locale, 'posts', { campaign: 'payment-failed-back', content: 'open-posts' }),
  trigger(
    'payment_recovered',
    [
      { key: 'after_pause', type: 'event', value: ['true'], operator: 'exact' },
      { key: 'billing_model', type: 'event', value: ['plans'], operator: 'exact' },
    ],
    '{person.id}',
    DAY_S
  ),
  // A draft workflow in PostHog, created 2026-12-16; Iker enables it.
  { kind: 'hog_flow_action', id: '01a280b0-e6dc-0000-290b-50ca28a2503d', actionId: 'email_payment_failed_back' }
)

/** On `subscription_ended_unpaid`: Stripe cancelled the plan after its last retry. */
export const paymentFailedEnded = email(
  'payment-failed-ended',
  'Billing · plan ended after a failed payment',
  ENDED,
  (locale) => keepPlanLink(locale, { campaign: 'payment-failed-ended', content: 'choose-plan' }),
  trigger('subscription_ended_unpaid', [], '{event.properties.subscription_id}', 30 * DAY_S),
  // A draft workflow in PostHog, created 2026-12-16; Iker enables it.
  { kind: 'hog_flow_action', id: '01a280b0-fffb-0000-579c-997dd34ec3eb', actionId: 'email_payment_failed_ended' }
)
