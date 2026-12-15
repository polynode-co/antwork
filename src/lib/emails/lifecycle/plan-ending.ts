import { emailButton, emailEyebrow, emailHeading, emailPanel, emailText } from '../../email-layout'
import { emailButtonWith, emailCheck, emailCross, emailItem, emailSectionLabel } from '../parts'
import { plural, type Locale } from './blocks'
import {
  P,
  PLAN,
  freePlanLine,
  keepPlanLink,
  planOnlyBranch,
  planOnlySentence,
  postsOverFreeLine,
  postsToDraftsAtEndLine,
} from './plan-ending-copy'
import { bilingualEmail, type LocalizedEmail } from './shell'
import { pausedOnFreeLine, plainText } from './trial-copy'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'plan-ending'

/** Accounts that keep publishing on Free: what the end leaves alone. */
const NO_PAUSE = `${P}.accounts_over_free == 0`
/** Posts scheduled after the end that stay scheduled: on the accounts Free keeps, within its month. */
const AFTER = `${P}.scheduled_kept_after_end`
/** Posts the end moves back to drafts. */
const TO_DRAFTS = `${P}.posts_to_drafts`

/**
 * Sent on `subscription_ending`, which the hourly sweep fires
 * `CANCEL_ENDING_NOTICE_DAYS` (3) before a cancelled plan's period end, only
 * while Stripe still says it ends. What this reader loses, in their own
 * numbers: the accounts that pause (by name), the scheduled posts that go
 * back to drafts at the end (#3399), how their last 30 days compare with
 * Free's month, and the features their plan has that Free does not. Then the
 * one click that keeps the plan.
 */
const COPY = {
  en: {
    subject: `What changes when your ${PLAN} plan ends on {{ ${P}.ends_on_en }}`,
    preheader: `Your account moves to Free then. Here is what that means for your setup.`,
    eyebrow: 'Billing · Your plan',
    title: `Your ${PLAN} plan ends on {{ ${P}.end_at_en }}`,
    lead: `After that your account moves to ${freePlanLine('en')}. Here is what that means for what you have set up.`,
    changes: 'What changes on Free',
    notOnFree: `Not on Free`,
    stays: 'What stays',
    allActive: `<strong>${plural(`${P}.accounts`, 'Your account stays active', `Your {{ ${P}.accounts }} accounts stay active`)}</strong>, because Free covers {{ ${P}.free_accounts }}.`,
    scheduled: `${plural(AFTER, 'Your post scheduled', `Your {{ ${AFTER} }} posts scheduled`)} after {{ ${P}.ends_on_en }} within Free's limits still ${plural(AFTER, 'goes', 'go')} out at ${plural(AFTER, 'its time', 'their times')}.`,
    content: 'Your drafts, posts and media stay where they are.',
    cta: `Keep ${PLAN}`,
    alt: 'Happy on Free? You do not need to do anything.',
    human: 'Not sure, or something did not work for you? Reply to this email. It goes to Iker, who reads every one.',
    reason: 'You get this because your Antwork plan is ending.',
  },
  es: {
    subject: `Lo que cambia cuando tu plan ${PLAN} termine el {{ ${P}.ends_on_es }}`,
    preheader: 'Entonces tu cuenta pasa al plan Free. Esto es lo que significa para lo que tienes.',
    eyebrow: 'Facturación · Tu plan',
    title: `Tu plan ${PLAN} termina el {{ ${P}.end_at_es }}`,
    lead: `Después tu cuenta pasa al ${freePlanLine('es')}. Esto es lo que significa para lo que tienes configurado.`,
    changes: 'Lo que cambia en el plan Free',
    notOnFree: 'No está en el plan Free',
    stays: 'Lo que se queda',
    allActive: `<strong>${plural(`${P}.accounts`, 'Tu cuenta sigue activa', `Tus {{ ${P}.accounts }} cuentas siguen activas`)}</strong>, porque el plan Free incluye {{ ${P}.free_accounts }}.`,
    scheduled: `${plural(AFTER, 'Tu post programado', `Tus {{ ${AFTER} }} posts programados`)} después del {{ ${P}.ends_on_es }} dentro de los límites del plan Free ${plural(AFTER, 'sale', 'salen')} a su hora.`,
    content: 'Tus borradores, posts y archivos se quedan donde están.',
    cta: `Mantener ${PLAN}`,
    alt: '¿Te basta el plan Free? No tienes que hacer nada.',
    human: '¿Dudas, o algo no te funcionó? Responde a este correo. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque tu plan de Antwork está terminando.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const keep = keepPlanLink(locale, { campaign: CAMPAIGN, content: 'keep-plan' })
  // The consequences that apply to this reader, one row each.
  const changes = (wrap: (s: string) => string) =>
    pausedOnFreeLine(locale, P, wrap) +
    postsToDraftsAtEndLine(locale, wrap, { kept: false }) +
    postsOverFreeLine(locale, wrap)
  const stays = (wrap: (s: string) => string) =>
    `{% if ${P}.accounts > 0 and ${NO_PAUSE} %}${wrap(c.allActive)}{% endif %}` +
    `{% if ${AFTER} > 0 %}${wrap(c.scheduled)}{% endif %}` +
    wrap(c.content)
  const changesHtml = changes((s) => emailItem(s))
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.title),
      emailText(c.lead),
      emailPanel(
        `{% if ${P}.accounts_over_free > 0 or ${TO_DRAFTS} > 0 or ${P}.posts_last_30d_over_free > 0 %}${emailSectionLabel(c.changes)}${changesHtml}{% endif %}` +
          emailSectionLabel(c.notOnFree) +
          emailCross(planOnlySentence(locale)) +
          emailSectionLabel(c.stays) +
          stays((s) => emailCheck(s))
      ),
      emailButtonWith(emailButton(keep, c.cta), c.alt),
    ].join('\n'),
    text: plainText(
      [
        c.title, '',
        c.lead, '',
        `${changes((s) => `${s}\n\n`)}${c.notOnFree}:\n${planOnlyBranch(locale, (item) => `- ${item}\n`)}`,
        `${c.stays}:\n${stays((s) => `- ${s}\n`)}`,
        `${c.cta}: ${keep}`, '',
        c.alt,
      ].join('\n')
    ),
  }
}

/** Sent on `subscription_ending` (`billing/subscription-cancel-notices.ts`). */
export const planEnding: LifecycleEmail = {
  key: 'plan-ending',
  name: 'Billing · plan ending (3 days before)',
  // A draft workflow in PostHog (#3394), created 2026-11-25; Iker enables it.
  target: { kind: 'hog_flow_action', id: '01a21361-cc0c-0000-fc10-c19815df858e', actionId: 'email_plan_ending' },
  sender: 'billing',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    { campaign: CAMPAIGN, kind: 'system', human: { en: COPY.en.human, es: COPY.es.human } }
  ),
}
