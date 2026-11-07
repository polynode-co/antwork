import { emailButton, emailText } from '../../email-layout'
import { PLANS } from '../../billing/entitlements'
import { type Locale } from './blocks'
import { bilingualEmail, homeLink, liquidGreeting, upgradeLink, type LocalizedEmail } from './shell'
import { outgrowsTrialPlan, pausedOnFreeLine, pitchedPlan, plainText, planFitLine, postsToDraftsLine } from './trial-copy'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'pro-trial-ending-update'

/** `pro_trial_ending_updated` from the hourly trial sweep (`billing/pro-trial-sweep.ts`). */
const P = 'event.properties'

const F = PLANS.free

/**
 * Sent once when, after the "trial ends soon" notice, the drop to Free got
 * worse: the user connected accounts past Free's or queued posts past its
 * month (`maybeSendUpdate`). Short, and only the numbers that matter: when,
 * which accounts pause, which posts move, and the one button that avoids it.
 * Never within three hours of the end; the "you're on Free now" email covers
 * that.
 */
const COPY = {
  en: {
    subject: 'Updated: what changes when your trial ends on {{ ' + P + '.trial_end_at_en }}',
    preheader: 'You added to your setup since my last email, so here are your new numbers.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `You have added to your setup since my last email, so here are your updated numbers. Your {{ ${P}.trial_plan_name }} trial ends on <strong>{{ ${P}.trial_end_at_en }}</strong>.`,
    keep: `{% if ${outgrowsTrialPlan(P)} %}Move to{% else %}Keep{% endif %} ${pitchedPlan(P, 'name')} and nothing pauses or moves.`,
    cta: `{% if ${outgrowsTrialPlan(P)} %}Move to{% else %}Keep{% endif %} ${pitchedPlan(P, 'name')}`,
    alt: `Happy on Free? You do not need to do anything. You can choose which ${F.accounts} accounts stay active any time on the Connections page.`,
    manage: 'Choose your accounts',
    reason: 'You get this because your Antwork trial is ending and your setup changed.',
  },
  es: {
    subject: 'Actualizado: lo que cambia cuando tu prueba termine el {{ ' + P + '.trial_end_at_es }}',
    preheader: 'Has ampliado tu configuración desde mi último email, así que estos son tus nuevos números.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Has ampliado tu configuración desde mi último email, así que estos son tus números actualizados. Tu prueba de {{ ${P}.trial_plan_name }} termina el <strong>{{ ${P}.trial_end_at_es }}</strong>.`,
    keep: `{% if ${outgrowsTrialPlan(P)} %}Pasa a{% else %}Mantén{% endif %} ${pitchedPlan(P, 'name')} y no se pausa ni se mueve nada.`,
    cta: `{% if ${outgrowsTrialPlan(P)} %}Pasar a{% else %}Mantener{% endif %} ${pitchedPlan(P, 'name')}`,
    alt: `¿Te basta el plan Free? No tienes que hacer nada. Puedes elegir qué ${F.accounts} cuentas siguen activas cuando quieras en la página de Conexiones.`,
    manage: 'Elegir tus cuentas',
    reason: 'Recibes esto porque tu prueba de Antwork está terminando y tu configuración cambió.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  // The trial's plan, or the smallest that holds every account when it would pause some.
  const url = upgradeLink(locale, { campaign: CAMPAIGN, content: 'keep-plan' }, pitchedPlan(P, 'id'))
  const manage = homeLink(locale, 'connections', { campaign: CAMPAIGN, content: 'choose-accounts' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      planFitLine(locale, P, 'notice', (s) => emailText(s)),
      pausedOnFreeLine(locale, P, (s) => emailText(s)),
      postsToDraftsLine(locale, P, (s) => emailText(s)),
      emailText(c.keep),
      emailButton(url, c.cta),
      emailText(`${c.alt} <a href="${manage}">${c.manage}</a>`, { last: true }),
    ].join('\n'),
    text: plainText(
      [
        c.greeting, '', c.lead, '',
        `${planFitLine(locale, P, 'notice', (s) => `${s}\n\n`)}${pausedOnFreeLine(locale, P, (s) => `${s}\n\n`)}${postsToDraftsLine(locale, P, (s) => `${s}\n\n`)}${c.keep}`, '',
        `${c.cta}: ${url}`, '',
        c.alt, `${c.manage}: ${manage}`,
      ].join('\n')
    ),
  }
}

/** Sent on `pro_trial_ending_updated`, once, when the drop to Free grew after the notice. */
export const proTrialEndingUpdate: LifecycleEmail = {
  key: 'pro-trial-ending-update',
  name: 'Billing — trial ending, update',
  // Created 2026-11-06 as a draft; enable after the first prd deploy has synced this copy.
  target: { kind: 'hog_flow_action', id: '01a1b0ac-4732-0000-f4d7-7e5f1525239f', actionId: 'email_trial_ending_update' },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
