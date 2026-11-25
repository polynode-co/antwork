import { emailButton, emailEyebrow, emailHeading, emailPanel, emailText } from '../../email-layout'
import { emailArrowLink, emailButtonWith, emailCheck, emailCross, emailItem, emailSectionLabel } from '../parts'
import { plural, type Locale } from './blocks'
import { P, PLAN, freePlanLine, planOnlyBranch } from './plan-ending-copy'
import { bilingualEmail, homeLink, upgradeLink, type LocalizedEmail } from './shell'
import { keptReason, plainText } from './trial-copy'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'plan-ended'

const PAUSED = `${P}.accounts_paused`
const ACCOUNTS = `${P}.accounts`
/** This month already used Free's posts, so new ones wait. */
const AT_CAP = `${P}.posts_this_month >= ${P}.free_posts_per_month`

/**
 * Sent on `subscription_cancelled` with `billing_model: 'plans'`: a paid plan
 * the user cancelled has ended and `syncProSubscription` has moved them to
 * Free, pausing the accounts above Free's. What changed (the paused accounts
 * by name, Free's monthly posts if this month is already past them, the
 * features gone), what still works, and the way back: the same plan and
 * period, straight to Checkout.
 */
const COPY = {
  en: {
    subject: 'You are on Antwork Free now',
    preheader: `Your ${PLAN} plan has ended. Here is what changed, and how to come back.`,
    eyebrow: 'Billing · Your plan',
    title: "You're on Free now",
    lead: `Your ${PLAN} plan has ended and your account is on ${freePlanLine('en')}. Your drafts, posts and media stay where they are.`,
    changed: 'What changed',
    paused: `{% if ${P}.paused_accounts_en != blank %}<strong>Paused: {{ ${P}.paused_accounts_en }}.</strong> Still active: {{ ${P}.kept_accounts_en }}${keptReason('en', P, 'past')}. Paused accounts stay connected but do not publish, and posts scheduled on them will not go out.{% else %}<strong>${plural(PAUSED, 'Your newest account is paused.', `{{ ${PAUSED} }} of your newest accounts are paused.`)}</strong> ${plural(PAUSED, 'It stays', 'They stay')} connected but ${plural(PAUSED, 'does', 'do')} not publish.{% endif %}`,
    posts: `You have already scheduled or published {{ ${P}.posts_this_month }} posts this month, Free's {{ ${P}.free_posts_per_month }}, so <strong>new posts wait until {{ ${P}.posts_reset_on_en }}</strong>.`,
    gone: `No longer on your plan`,
    works: 'What still works',
    allActive: `<strong>${plural(ACCOUNTS, 'Your account stays active', `Your {{ ${ACCOUNTS} }} accounts stay active`)}</strong>, because Free covers {{ ${P}.free_accounts }}.`,
    publishes: 'Every post scheduled on an active account goes out at its time, and your AI keeps drafting, scheduling and publishing through Antwork as before.',
    choose: `<strong>To change which {{ ${P}.free_accounts }} publish:</strong> open the Connections page and press Choose active accounts.`,
    cta: `Come back to ${PLAN}`,
    manage: 'Choose your accounts',
    human: 'Something look wrong? Reply to this email. It goes to Iker, who reads every one.',
    reason: 'You get this because your Antwork plan ended.',
  },
  es: {
    subject: 'Ya estás en Antwork Free',
    preheader: `Tu plan ${PLAN} ha terminado. Esto es lo que ha cambiado y cómo volver.`,
    eyebrow: 'Facturación · Tu plan',
    title: 'Ya estás en el plan Free',
    lead: `Tu plan ${PLAN} ha terminado y tu cuenta está en el ${freePlanLine('es')}. Tus borradores, posts y archivos se quedan donde están.`,
    changed: 'Lo que ha cambiado',
    paused: `{% if ${P}.paused_accounts_es != blank %}<strong>En pausa: {{ ${P}.paused_accounts_es }}.</strong> ${plural(`${P}.kept_accounts`, 'Sigue activa', 'Siguen activas')}: {{ ${P}.kept_accounts_es }}${keptReason('es', P, 'past')}. Las cuentas en pausa siguen conectadas, pero no publican, y los posts programados en ellas no saldrán.{% else %}<strong>${plural(PAUSED, 'Tu cuenta más reciente está en pausa.', `{{ ${PAUSED} }} de tus cuentas más recientes están en pausa.`)}</strong> ${plural(PAUSED, 'Sigue conectada, pero no publica.', 'Siguen conectadas, pero no publican.')}{% endif %}`,
    posts: `Este mes ya has programado o publicado {{ ${P}.posts_this_month }} posts, los {{ ${P}.free_posts_per_month }} del plan Free, así que <strong>los nuevos esperan hasta el {{ ${P}.posts_reset_on_es }}</strong>.`,
    gone: 'Ya no está en tu plan',
    works: 'Lo que sigue funcionando',
    allActive: `<strong>${plural(ACCOUNTS, 'Tu cuenta sigue activa', `Tus {{ ${ACCOUNTS} }} cuentas siguen activas`)}</strong>, porque el plan Free incluye {{ ${P}.free_accounts }}.`,
    publishes: 'Cada post programado en una cuenta activa sale a su hora, y tu IA sigue redactando, programando y publicando con Antwork como antes.',
    choose: `<strong>Para cambiar qué {{ ${P}.free_accounts }} publican:</strong> abre la página de Conexiones y pulsa Elegir cuentas activas.`,
    cta: `Volver a ${PLAN}`,
    manage: 'Elegir tus cuentas',
    human: '¿Algo no cuadra? Responde a este correo. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque terminó tu plan de Antwork.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  // The plan and period they had, straight to Checkout (`upgradeLink`). No
  // quotes in the Liquid: the href is HTML-escaped.
  const back = upgradeLink(
    locale,
    { campaign: CAMPAIGN, content: 'resubscribe' },
    `{{ ${P}.plan_id }}`,
    `{{ ${P}.checkout_interval }}`
  )
  const manage = homeLink(locale, 'connections', { campaign: CAMPAIGN, content: 'choose-accounts' })
  const changed = (wrap: (s: string) => string) =>
    `{% if ${PAUSED} > 0 %}${wrap(c.paused)}{% endif %}{% if ${AT_CAP} %}${wrap(c.posts)}{% endif %}`
  const works = (wrap: (s: string) => string) =>
    `{% if ${ACCOUNTS} > 0 and ${PAUSED} == 0 %}${wrap(c.allActive)}{% endif %}` +
    wrap(c.publishes) +
    `{% if ${PAUSED} > 0 %}${wrap(c.choose)}{% endif %}`
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.title),
      emailText(c.lead),
      emailPanel(
        `{% if ${PAUSED} > 0 or ${AT_CAP} %}${emailSectionLabel(c.changed)}${changed((s) => emailItem(s))}{% endif %}` +
          emailSectionLabel(c.gone) +
          planOnlyBranch(locale, (item) => emailCross(item)) +
          emailSectionLabel(c.works) +
          works((s) => emailCheck(s))
      ),
      `{% if ${PAUSED} > 0 %}${emailButtonWith(emailButton(back, c.cta), emailArrowLink(manage, c.manage))}{% else %}${emailButton(back, c.cta)}{% endif %}`,
    ].join('\n'),
    text: plainText(
      [
        c.title, '',
        c.lead, '',
        `${changed((s) => `${s}\n\n`)}${c.gone}:\n${planOnlyBranch(locale, (item) => `- ${item}\n`)}`,
        `${c.works}:\n${works((s) => `- ${s}\n`)}`,
        `${c.cta}: ${back}{% if ${PAUSED} > 0 %}\n${c.manage}: ${manage}{% endif %}`,
      ].join('\n')
    ),
  }
}

/** Sent on `subscription_cancelled` from the plans (`billing/subscription-cancel-notices.ts`). */
export const planEnded: LifecycleEmail = {
  key: 'plan-ended',
  name: 'Billing · plan ended',
  // A draft workflow in PostHog (#3394), created 2026-11-25; Iker enables it.
  target: { kind: 'hog_flow_action', id: '01a21361-f2f3-0000-6406-86e919931ab4', actionId: 'email_plan_ended' },
  sender: 'billing',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    { campaign: CAMPAIGN, kind: 'system', human: { en: COPY.en.human, es: COPY.es.human } }
  ),
}
