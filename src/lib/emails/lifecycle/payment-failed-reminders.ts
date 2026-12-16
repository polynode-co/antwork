import { emailButton, emailEyebrow, emailHeading, emailText } from '../../email-layout'
import { emailButtonWith } from '../parts'
import { type Locale } from './blocks'
import { P, PLAN, keepPlanLink } from './plan-ending-copy'
import { bilingualEmail, type LocalizedEmail } from './shell'
import { plainText } from './trial-copy'
import type { LifecycleEmail, LifecycleWorkflow } from './types'

/**
 * The two follow-ups to "your payment didn't go through" (`payment-failed.ts`),
 * both on `payment_failed_reminder` from the hourly sweep
 * (`billing/past-due-reminders.ts`), only while the failed invoice is still
 * open: a short reminder about three days later (`stage: reminder`), and a
 * last call the day before the grace ends, with the date the plan pauses
 * (`stage: last_call`). Same button as the first email: the signed link to
 * the unpaid invoice (`billing_update_url`).
 */

const UPDATE_CARD = `{{ ${P}.billing_update_url }}`

interface Copy {
  subject: string
  preheader: string
  eyebrow: string
  title: string
  lead: string
  then: string
  cta: string
  alt: string
  human: string
  reason: string
}

const SHARED = {
  en: {
    cta: 'Update card and pay',
    alt: `Or open Plan &amp; billing: <a href="KEEPLINK" style="color:inherit;">antwork.io/billing</a>`,
    human: 'Something wrong with the charge? Reply to this email. It goes to Iker, who reads every one.',
    reason: 'You get this because a payment for your Antwork plan failed and is still unpaid.',
  },
  es: {
    cta: 'Actualizar tarjeta y pagar',
    alt: `O abre Plan y facturación: <a href="KEEPLINK" style="color:inherit;">antwork.io/billing</a>`,
    human: '¿Algo raro con el cobro? Responde a este correo. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque ha fallado un pago de tu plan de Antwork y sigue pendiente.',
  },
}

/** Email 2, about day 3. */
const REMINDER: Record<Locale, Copy> = {
  en: {
    ...SHARED.en,
    subject: `Reminder: your ${PLAN} payment is still pending`,
    preheader: `${PLAN} stays on until {{ ${P}.grace_end_on_en }}. Updating your card takes a minute.`,
    eyebrow: 'Billing · Reminder',
    title: `Your ${PLAN} payment is still pending`,
    lead: `Quick reminder: the last charge for ${PLAN} still hasn't gone through. Update your card and you're all set.`,
    then: `Until then nothing changes: ${PLAN} stays on until {{ ${P}.grace_end_at_en }}.`,
  },
  es: {
    ...SHARED.es,
    subject: `Recordatorio: tu pago de ${PLAN} sigue pendiente`,
    preheader: `${PLAN} sigue activo hasta el {{ ${P}.grace_end_on_es }}. Actualizar la tarjeta lleva un minuto.`,
    eyebrow: 'Facturación · Recordatorio',
    title: `Tu pago de ${PLAN} sigue pendiente`,
    lead: `Un recordatorio rápido: el último cobro de ${PLAN} todavía no se ha completado. Actualiza tu tarjeta y listo.`,
    then: `Hasta entonces no cambia nada: ${PLAN} sigue activo hasta el {{ ${P}.grace_end_at_es }}.`,
  },
}

/** Email 3, the day before the grace ends. */
const LAST_CALL: Record<Locale, Copy> = {
  en: {
    ...SHARED.en,
    subject: `Last chance to keep ${PLAN}: it pauses on {{ ${P}.grace_end_on_en }}`,
    preheader: `Update your card before {{ ${P}.grace_end_at_en }} and nothing changes.`,
    eyebrow: 'Billing · Last chance',
    title: `${PLAN} pauses on {{ ${P}.grace_end_at_en }}`,
    lead: `Your payment for ${PLAN} still hasn't gone through. <strong>Update your card before then and nothing changes.</strong>`,
    then: `If it's still unpaid, your account moves to Free: the accounts above Free's pause. Nothing is deleted, and paying brings ${PLAN} back with everything as it was.`,
  },
  es: {
    ...SHARED.es,
    subject: `Última oportunidad para mantener ${PLAN}: se pausa el {{ ${P}.grace_end_on_es }}`,
    preheader: `Actualiza tu tarjeta antes del {{ ${P}.grace_end_at_es }} y no cambia nada.`,
    eyebrow: 'Facturación · Última oportunidad',
    title: `${PLAN} se pausa el {{ ${P}.grace_end_at_es }}`,
    lead: `Tu pago de ${PLAN} todavía no se ha completado. <strong>Actualiza tu tarjeta antes y no cambia nada.</strong>`,
    then: `Si sigue sin pagarse, tu cuenta pasa al plan Free: las cuentas por encima de las del plan Free se pausan. No se borra nada, y al pagar ${PLAN} vuelve con todo como estaba.`,
  },
}

function render(copy: Record<Locale, Copy>, campaign: string, locale: Locale): LocalizedEmail {
  const c = copy[locale]
  const billing = keepPlanLink(locale, { campaign, content: 'billing' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.title),
      emailText(c.lead),
      emailText(c.then),
      emailButtonWith(emailButton(UPDATE_CARD, c.cta), c.alt.replace('KEEPLINK', billing)),
    ].join('\n'),
    text: plainText(
      [
        c.title, '',
        c.lead, '',
        c.then, '',
        `${c.cta}: ${UPDATE_CARD}`, '',
        `${locale === 'es' ? 'Plan y facturación' : 'Plan & billing'}: ${billing}`,
      ].join('\n')
    ),
  }
}

/**
 * The trigger each workflow owns in git: `payment_failed_reminder` at one
 * `stage`, masked per invoice for 30 days, so one invoice gets each follow-up
 * once even if the event were sent twice. The sweep's own count
 * (`pastDueEmails.sent`) is the first guard; this is the second.
 */
export function reminderWorkflow(stage: 'reminder' | 'last_call'): LifecycleWorkflow {
  return {
    trigger: {
      type: 'event',
      filters: {
        events: [
          {
            id: 'payment_failed_reminder',
            name: 'payment_failed_reminder',
            type: 'events',
            properties: [
              { key: 'stage', type: 'event', value: [stage], operator: 'exact' },
              { key: 'is_internal', type: 'event', value: ['true'], operator: 'is_not' },
            ],
          },
        ],
        source: 'events',
        filter_test_accounts: true,
      },
    },
    trigger_masking: { hash: '{event.properties.invoice_id}', ttl: 2_592_000, threshold: null },
  }
}

function email(
  key: string,
  name: string,
  copy: Record<Locale, Copy>,
  stage: 'reminder' | 'last_call'
): Omit<LifecycleEmail, 'target'> {
  return {
    key,
    name,
    workflow: reminderWorkflow(stage),
    sender: 'billing',
    ...bilingualEmail(
      { en: render(copy, key, 'en'), es: render(copy, key, 'es') },
      { campaign: key, kind: 'system', human: { en: copy.en.human, es: copy.es.human } }
    ),
  }
}

/** Email 2 of 3: `payment_failed_reminder` with `stage: reminder`, about day 3. */
export const paymentFailedReminder: LifecycleEmail = {
  ...email('payment-failed-reminder', 'Billing · payment failed (reminder)', REMINDER, 'reminder'),
  // A draft workflow in PostHog, created 2026-12-16; Iker enables it.
  target: { kind: 'hog_flow_action', id: '01a2809b-c044-0000-eca8-62a6cb622511', actionId: 'email_payment_failed_reminder' },
}

/** Email 3 of 3: `payment_failed_reminder` with `stage: last_call`, the day before the grace ends. */
export const paymentFailedLastCall: LifecycleEmail = {
  ...email('payment-failed-last-call', 'Billing · payment failed (last chance)', LAST_CALL, 'last_call'),
  // A draft workflow in PostHog, created 2026-12-16; Iker enables it.
  target: { kind: 'hog_flow_action', id: '01a2809c-6ef6-0000-504b-e6ec1cbd35cf', actionId: 'email_payment_failed_last_call' },
}
