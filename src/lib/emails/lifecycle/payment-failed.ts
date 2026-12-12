import { emailButton, emailEyebrow, emailHeading, emailPanel, emailText } from '../../email-layout'
import { emailButtonWith, emailCheck, emailSectionLabel } from '../parts'
import { type Locale } from './blocks'
import { P, PLAN, keepPlanLink } from './plan-ending-copy'
import { bilingualEmail, type LocalizedEmail } from './shell'
import { plainText } from './trial-copy'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'payment-failed'

/**
 * A signed Antwork link (`billing_update_url`, set by
 * `billing/past-due-notices.ts`, `billing/card-update-token.ts`) that opens,
 * without signing in, the unpaid invoice's Stripe page, where a new card pays
 * it at once, or Stripe's card form once nothing is unpaid. Paying there is
 * the action itself, so a mail scanner opening it changes nothing.
 */
const UPDATE_CARD = `{{ ${P}.billing_update_url }}`

/**
 * Sent on `payment_failed_notice`, once per failed renewal invoice (never per
 * retry): the card was declined, the plan stays on until the grace ends
 * (`PAST_DUE_GRACE_DAYS`, `billing/past-due.ts`), on the reader's clock, and
 * the one click that fixes it. After the grace the account moves to Free
 * until it is paid; nothing is deleted, and paying brings it all back.
 *
 * Stripe's own failed-payment email may go out too; this one is the
 * product's: the plan by name, the date, and what happens to the account.
 */
const COPY = {
  en: {
    subject: `Your payment didn't go through: update your card to keep ${PLAN}`,
    preheader: `${PLAN} stays on until {{ ${P}.grace_end_on_en }}. Updating your card takes a minute.`,
    eyebrow: 'Billing · Payment',
    title: `Your last payment for ${PLAN} didn't go through`,
    lead: `We tried to charge your card for ${PLAN} and it was declined. This happens: a card expires, a bank blocks a charge. <strong>Update your card to keep ${PLAN}.</strong>`,
    until: `Until {{ ${P}.grace_end_at_en }}`,
    keeps: `${PLAN} stays on: your accounts keep publishing and your scheduled posts go out at their times.`,
    retry: 'We retry the card over the next few days, so if your bank just held it you may not need to do anything.',
    after: 'After that',
    free: `If it is still unpaid, your account moves to Free until it is paid: the accounts above Free's pause. Nothing is deleted, and paying brings ${PLAN} back with everything as it was.`,
    cta: 'Update card and pay',
    alt: `Or open Plan &amp; billing: <a href="KEEPLINK" style="color:inherit;">antwork.io/billing</a>`,
    human: "Something wrong with the charge? Reply to this email. It goes to Iker, who reads every one.",
    reason: 'You get this because a payment for your Antwork plan failed.',
  },
  es: {
    subject: `Tu pago no se completó: actualiza tu tarjeta para mantener ${PLAN}`,
    preheader: `${PLAN} sigue activo hasta el {{ ${P}.grace_end_on_es }}. Actualizar la tarjeta lleva un minuto.`,
    eyebrow: 'Facturación · Pago',
    title: `Tu último pago de ${PLAN} no se completó`,
    lead: `Intentamos cobrar ${PLAN} en tu tarjeta y fue rechazada. Pasa: una tarjeta caduca, un banco bloquea un cargo. <strong>Actualiza tu tarjeta para mantener ${PLAN}.</strong>`,
    until: `Hasta el {{ ${P}.grace_end_at_es }}`,
    keeps: `${PLAN} sigue activo: tus cuentas siguen publicando y tus posts programados salen a su hora.`,
    retry: 'Reintentamos el cobro en los próximos días, así que si tu banco solo lo retuvo puede que no tengas que hacer nada.',
    after: 'Después',
    free: `Si sigue sin pagarse, tu cuenta pasa al plan Free hasta que se pague: las cuentas por encima de las del plan Free se pausan. No se borra nada, y al pagar ${PLAN} vuelve con todo como estaba.`,
    cta: 'Actualizar tarjeta y pagar',
    alt: `O abre Plan y facturación: <a href="KEEPLINK" style="color:inherit;">antwork.io/billing</a>`,
    human: '¿Algo raro con el cobro? Responde a este correo. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque ha fallado un pago de tu plan de Antwork.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const billing = keepPlanLink(locale, { campaign: CAMPAIGN, content: 'billing' })
  const alt = c.alt.replace('KEEPLINK', billing)
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.title),
      emailText(c.lead),
      emailPanel(
        emailSectionLabel(c.until) +
          emailCheck(c.keeps) +
          emailCheck(c.retry) +
          emailSectionLabel(c.after) +
          emailText(c.free)
      ),
      emailButtonWith(emailButton(UPDATE_CARD, c.cta), alt),
    ].join('\n'),
    text: plainText(
      [
        c.title, '',
        c.lead, '',
        `${c.until}: ${c.keeps} ${c.retry}`, '',
        `${c.after}: ${c.free}`, '',
        `${c.cta}: ${UPDATE_CARD}`, '',
        `${locale === 'es' ? 'Plan y facturación' : 'Plan & billing'}: ${billing}`,
      ].join('\n')
    ),
  }
}

/** Sent on `payment_failed_notice` (`billing/past-due-notices.ts`). */
export const paymentFailed: LifecycleEmail = {
  key: 'payment-failed',
  name: 'Billing · payment failed',
  // A draft workflow in PostHog (trigger `payment_failed_notice`, masked per
  // `invoice_id`), created once the copy was approved; Iker enables it.
  target: {
    kind: 'hog_flow_action',
    id: '01a25f4f-1e3d-0000-b0c2-e1321a6b43b0',
    actionId: 'email_payment_failed',
  },
  sender: 'billing',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    { campaign: CAMPAIGN, kind: 'system', human: { en: COPY.en.human, es: COPY.es.human } }
  ),
}
