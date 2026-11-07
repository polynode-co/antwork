import { emailButton, emailText } from '../../email-layout'
import { PLANS } from '../../billing/entitlements'
import { plural, type Locale } from './blocks'
import { bilingualEmail, homeLink, liquidGreeting, upgradeLink, type LocalizedEmail } from './shell'
import { draftReasons, pitchedPlan, plainText, planFitLine } from './trial-copy'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'pro-trial-ended'

/** `pro_trial_ended` from the trial sweep (`billing/pro-trial-sweep.ts`). */
const P = 'event.properties'

const F = PLANS.free

/** Had the founding offer, and it ran out with the trial: one line says so, nothing more. */
const OFFER_ENDED = `${P}.founding_offer_ended`

const PAUSED = `${P}.accounts_paused`
const MOVED = `${P}.posts_moved_to_drafts`

/** Undo the drop: the paused accounts, the moved posts, or both, named as they apply. */
const comesBack = (locale: Locale) =>
  locale === 'es'
    ? `{% if ${PAUSED} > 0 %}${plural(PAUSED, 'tu cuenta en pausa vuelve', 'tus cuentas en pausa vuelven')} a publicar{% endif %}{% if ${PAUSED} > 0 and ${MOVED} > 0 %} y {% endif %}{% if ${MOVED} > 0 %}${plural(MOVED, 'el post que aún no ha pasado se programa', 'los posts que aún no han pasado se programan')} de nuevo a su hora{% endif %}`
    : `{% if ${PAUSED} > 0 %}${plural(PAUSED, 'your paused account starts', 'your paused accounts start')} publishing again{% endif %}{% if ${PAUSED} > 0 and ${MOVED} > 0 %} and {% endif %}{% if ${MOVED} > 0 %}${plural(MOVED, 'the post still ahead goes', 'the posts still ahead go')} back on schedule at ${plural(MOVED, 'its time', 'their times')}{% endif %}`

const COPY = {
  en: {
    subject: 'You are on Antwork Free now',
    preheader: `${F.accounts} accounts and ${F.postsPerMonth} posts a month, still free.`,
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `Your {{ ` + P + `.trial_plan_name }} trial has ended and your account is on <strong>Free: ${F.accounts} accounts and ${F.postsPerMonth} posts a month</strong>, at no cost. Analytics are on every paid plan.`,
    none: `You have not connected a social account yet. Free covers ${F.accounts}, so you can connect one and start posting without paying.`,
    paused: `<strong>${plural(PAUSED, 'Your newest account is paused.', `{{ ${PAUSED} }} of your newest accounts are paused.`)}</strong> ${plural(PAUSED, 'It stays', 'They stay')} connected; choose which ${F.accounts} stay active on the Connections page.`,
    drafts: `<strong>{% if ${MOVED} == 1 %}1 scheduled post went{% else %}{{ ${MOVED} }} scheduled posts went{% endif %} back to drafts</strong>${draftReasons('en', MOVED, `${P}.posts_moved_over_cap`, `${P}.posts_moved_paused`, 'drop')}. ${plural(MOVED, 'It keeps its', 'They keep their')} text, media and time.`,
    posts: `You have already scheduled or published {{ ${P}.posts_this_month }} posts this month, Free's ${F.postsPerMonth}, so <strong>new posts wait until {{ ${P}.posts_reset_on_en }}</strong>. Upgrade to keep posting now.`,
    offer: 'Your founding offer ended with the trial. The plans are there at their usual price whenever you need more.',
    cta: 'Pick a plan',
    connect: 'Connect your first account',
    orPlan: 'Or pick a plan',
    reactivate: 'Reactivate everything',
    reactivateLine: `Upgrade to ${pitchedPlan(P, 'name')} and everything comes back as it was: ${comesBack('en')}.`,
    manage: 'Choose your accounts',
    reason: 'You get this because your Antwork trial ended.',
  },
  es: {
    subject: 'Ya estás en Antwork Free',
    preheader: `${F.accounts} cuentas y ${F.postsPerMonth} posts al mes, sin coste.`,
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Tu prueba de {{ ` + P + `.trial_plan_name }} ha terminado y tu cuenta está en el <strong>plan Free: ${F.accounts} cuentas y ${F.postsPerMonth} posts al mes</strong>, sin coste. Las analíticas están en todos los planes de pago.`,
    none: `Todavía no has conectado ninguna red social. El plan Free incluye ${F.accounts}, así que puedes conectar una y empezar a publicar sin pagar.`,
    paused: `<strong>${plural(PAUSED, 'Tu cuenta más reciente está en pausa.', `{{ ${PAUSED} }} de tus cuentas más recientes están en pausa.`)}</strong> ${plural(PAUSED, 'Sigue conectada', 'Siguen conectadas')}; elige qué ${F.accounts} siguen activas en la página de Conexiones.`,
    drafts: `<strong>{% if ${MOVED} == 1 %}1 post programado volvió{% else %}{{ ${MOVED} }} posts programados volvieron{% endif %} a borradores</strong>${draftReasons('es', MOVED, `${P}.posts_moved_over_cap`, `${P}.posts_moved_paused`, 'drop')}. ${plural(MOVED, 'Conserva', 'Conservan')} el texto, los archivos y la hora.`,
    posts: `Este mes ya has programado o publicado {{ ${P}.posts_this_month }} posts, los ${F.postsPerMonth} del plan Free, así que <strong>los nuevos esperan hasta el {{ ${P}.posts_reset_on_es }}</strong>. Mejora el plan para seguir publicando ya.`,
    offer: 'Tu oferta fundadora terminó con la prueba. Los planes siguen ahí a su precio normal cuando necesites más.',
    cta: 'Elegir un plan',
    connect: 'Conectar tu primera cuenta',
    orPlan: 'O elegir un plan',
    reactivate: 'Reactivar todo',
    reactivateLine: `Pasa a ${pitchedPlan(P, 'name')} y todo vuelve a estar como antes: ${comesBack('es')}.`,
    manage: 'Elegir tus cuentas',
    reason: 'Recibes esto porque terminó tu prueba de Antwork.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const upgrade = upgradeLink(locale, { campaign: CAMPAIGN, content: 'upgrade' })
  // Something was paused or moved: the button takes them to the plan they
  // tried, or to the smallest that holds every account when the trial's plan
  // would keep some paused (`planFitLine`), and says it undoes the drop.
  const reactivateUrl = upgradeLink(locale, { campaign: CAMPAIGN, content: 'reactivate' }, pitchedPlan(P, 'id'))
  const moved = `${MOVED} > 0 or ${PAUSED} > 0`
  // Nothing connected: Free already covers what they need, so the ask is to connect.
  const empty = `${P}.accounts == 0`
  const connect = homeLink(locale, 'connections', { campaign: CAMPAIGN, content: 'connect' })
  const manage = homeLink(locale, 'connections', { campaign: CAMPAIGN, content: 'choose-accounts' })
  // `accounts` is new on the event (2026-11-06): an older event without it is not "empty".
  const isEmpty = `{% if ${P}.accounts != blank and ${empty} %}`
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      `${isEmpty}${emailText(c.none)}{% endif %}`,
      `{% if ${PAUSED} > 0 %}${emailText(c.paused)}{% endif %}`,
      `{% if ${MOVED} > 0 %}${emailText(c.drafts)}{% endif %}`,
      `{% if ${P}.posts_this_month >= ${P}.free_posts_per_month %}${emailText(c.posts)}{% endif %}`,
      `{% if ${OFFER_ENDED} %}${emailText(c.offer)}{% endif %}`,
      `{% if ${moved} %}${planFitLine(locale, P, 'drop', (s) => emailText(s))}${emailText(c.reactivateLine)}${emailButton(reactivateUrl, c.reactivate)}` +
        `{% if ${PAUSED} > 0 %}${emailText(`<a href="${manage}">${c.manage}</a>`, { last: true })}{% endif %}` +
        `{% elsif ${P}.accounts != blank and ${empty} %}${emailButton(connect, c.connect)}${emailText(`<a href="${upgrade}">${c.orPlan}</a>`, { last: true })}` +
        `{% else %}${emailButton(upgrade, c.cta)}{% endif %}`,
    ].join('\n'),
    text: plainText(
      [
        c.greeting, '', c.lead, '',
        `${isEmpty}${c.none}\n\n{% endif %}{% if ${PAUSED} > 0 %}${c.paused}\n\n{% endif %}` +
          `{% if ${MOVED} > 0 %}${c.drafts}\n\n{% endif %}{% if ${P}.posts_this_month >= ${P}.free_posts_per_month %}${c.posts}\n\n{% endif %}{% if ${OFFER_ENDED} %}${c.offer}\n\n{% endif %}` +
          `{% if ${moved} %}${planFitLine(locale, P, 'drop', (s) => `${s}\n\n`)}${c.reactivateLine}\n\n${c.reactivate}: ${reactivateUrl}{% if ${PAUSED} > 0 %}\n${c.manage}: ${manage}{% endif %}` +
          `{% elsif ${P}.accounts != blank and ${empty} %}${c.connect}: ${connect}\n${c.orPlan}: ${upgrade}` +
          `{% else %}${c.cta}: ${upgrade}{% endif %}`,
      ].join('\n')
    ),
  }
}

/** Sent on `pro_trial_ended`, once the trial sweep has moved the user to Free. */
export const proTrialEnded: LifecycleEmail = {
  key: 'pro-trial-ended',
  name: 'Billing — trial ended',
  // A draft workflow in PostHog (pricing-v2), created 2026-10-29; enabled on launch day.
  target: { kind: 'hog_flow_action', id: '01a188ae-a350-0000-26b3-20052cdf8a66', actionId: 'email_trial_ended' },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
