import { emailButton, emailEyebrow, emailHeading, emailPanel, emailText } from '../../email-layout'
import { emailButtonWith, emailCheck, emailItem, emailSectionLabel } from '../parts'
import { type Locale } from './blocks'
import { P, PLAN, freePlanLine, keepPlanLink, postsToDraftsAtEndLine } from './plan-ending-copy'
import { bilingualEmail, type LocalizedEmail } from './shell'
import { pausedOnFreeLine, plainText } from './trial-copy'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'plan-cancel-confirmed'

/**
 * Sent on `subscription_cancel_scheduled`, the moment a paid plan is set to
 * end at its period end (the plan page's "Move to Free", or Stripe's
 * portal): the date it ends, that nothing changes until then, what Free does
 * to this account after it (the accounts that pause, by name, and the
 * scheduled posts that go back to drafts, #3399), and the one click that
 * takes it back.
 *
 * The end is a time on the reader's clock (`end_at_*`), never "in N days".
 */
const COPY = {
  en: {
    subject: `Your ${PLAN} plan ends on {{ ${P}.ends_on_en }}`,
    preheader: 'Everything keeps working until then. Changed your mind? Keep your plan in one click.',
    eyebrow: 'Billing · Your plan',
    title: `Your ${PLAN} plan ends on {{ ${P}.end_at_en }}`,
    lead: `You cancelled ${PLAN}, and you won't be charged again. <strong>Nothing changes until {{ ${P}.end_at_en }}</strong>: you keep everything ${PLAN} gives you until then.`,
    until: `Until {{ ${P}.ends_on_en }}`,
    keeps: `Your accounts keep publishing and your scheduled posts go out at their times.`,
    keepsMore: `Unlimited posts, analytics, comments and the rest of ${PLAN} stay on.`,
    after: 'After that',
    free: `Your account moves to ${freePlanLine('en')}. Your drafts, posts and media stay where they are.`,
    cta: `Keep ${PLAN}`,
    alt: 'Happy to move to Free? You do not need to do anything.',
    human: 'Cancelled because something did not work for you? Reply to this email. It goes to Iker, who reads every one.',
    reason: 'You get this because you cancelled your Antwork plan.',
  },
  es: {
    subject: `Tu plan ${PLAN} termina el {{ ${P}.ends_on_es }}`,
    preheader: 'Todo sigue funcionando hasta entonces. ¿Has cambiado de idea? Mantén tu plan con un clic.',
    eyebrow: 'Facturación · Tu plan',
    title: `Tu plan ${PLAN} termina el {{ ${P}.end_at_es }}`,
    lead: `Has cancelado ${PLAN} y no se te volverá a cobrar. <strong>No cambia nada hasta el {{ ${P}.end_at_es }}</strong>: hasta entonces conservas todo lo que te da ${PLAN}.`,
    until: `Hasta el {{ ${P}.ends_on_es }}`,
    keeps: 'Tus cuentas siguen publicando y tus posts programados salen a su hora.',
    keepsMore: `Los posts ilimitados, las analíticas, los comentarios y el resto de ${PLAN} siguen activos.`,
    after: 'Después',
    free: `Tu cuenta pasa al ${freePlanLine('es')}. Tus borradores, posts y archivos se quedan donde están.`,
    cta: `Mantener ${PLAN}`,
    alt: '¿Te basta el plan Free? No tienes que hacer nada.',
    human: '¿Has cancelado porque algo no te funcionó? Responde a este correo. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque has cancelado tu plan de Antwork.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const keep = keepPlanLink(locale, { campaign: CAMPAIGN, content: 'keep-plan' })
  // What Free does to this account: the accounts that pause, and the posts that go back to drafts.
  const after = (wrap: (s: string) => string) =>
    wrap(c.free) + pausedOnFreeLine(locale, P, wrap) + postsToDraftsAtEndLine(locale, wrap, { kept: true })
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
          emailCheck(c.keepsMore) +
          emailSectionLabel(c.after) +
          after((s) => emailItem(s))
      ),
      emailButtonWith(emailButton(keep, c.cta), c.alt),
    ].join('\n'),
    text: plainText(
      [
        c.title, '',
        c.lead, '',
        `${c.until}: ${c.keeps} ${c.keepsMore}`, '',
        `${c.after}: ${after((s) => `${s}\n\n`)}${c.cta}: ${keep}`, '',
        c.alt,
      ].join('\n')
    ),
  }
}

/** Sent on `subscription_cancel_scheduled` (`billing/subscription-cancel-notices.ts`). */
export const planCancelConfirmed: LifecycleEmail = {
  key: 'plan-cancel-confirmed',
  name: 'Billing · cancellation confirmed',
  // A draft workflow in PostHog (#3394), created 2026-11-25; Iker enables it.
  target: { kind: 'hog_flow_action', id: '01a21361-8d9f-0000-0f9e-398972615ea7', actionId: 'email_plan_cancel_confirmed' },
  sender: 'billing',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    { campaign: CAMPAIGN, kind: 'system', human: { en: COPY.en.human, es: COPY.es.human } }
  ),
}
