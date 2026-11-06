import { emailButton, emailText } from '../../email-layout'
import { PLANS } from '../../billing/entitlements'
import { plural, type Locale } from './blocks'
import { bilingualEmail, homeLink, liquidGreeting, upgradeLink, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'pro-trial-ended'

/** `pro_trial_ended` from the trial sweep (`billing/pro-trial-sweep.ts`). */
const P = 'event.properties'

const F = PLANS.free

/** Had the founding offer, and it ran out with the trial: one line says so, nothing more. */
const OFFER_ENDED = `${P}.founding_offer_ended`

const COPY = {
  en: {
    subject: 'You are on Antwork Free now',
    preheader: `${F.accounts} accounts and ${F.postsPerMonth} posts a month, still free.`,
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `Your {{ ` + P + `.trial_plan_name }} trial has ended and your account is on Free: ${F.accounts} accounts and ${F.postsPerMonth} posts a month, at no cost. Analytics are on every paid plan.`,
    paused: `{% if ${P}.accounts_paused > 0 %}${plural(`${P}.accounts_paused`, 'Your newest account is paused. It stays connected', `{{ ${P}.accounts_paused }} of your newest accounts are paused. They stay connected`)}; choose which ${F.accounts} stay active on the Connections page, or upgrade to bring ${plural(`${P}.accounts_paused`, 'it', 'them')} back.{% endif %}`,
    drafts: `{% if ${P}.posts_moved_to_drafts == 1 %}1 scheduled post went{% else %}{{ ${P}.posts_moved_to_drafts }} scheduled posts went{% endif %} back to drafts{% if ${P}.posts_moved_over_cap > 0 %}: {{ ${P}.posts_moved_over_cap }} past Free's ${F.postsPerMonth} posts in their month{% endif %}{% if ${P}.posts_moved_paused > 0 %}{% if ${P}.posts_moved_over_cap > 0 %}, and {% else %}: {% endif %}{{ ${P}.posts_moved_paused }} on paused accounts{% endif %}. They keep their text, media and time, and upgrading puts the ones still ahead back on schedule automatically.`,
    posts: `You have already scheduled or published {{ ${P}.posts_this_month }} posts this month, Free's ${F.postsPerMonth}, so new posts wait until {{ ${P}.posts_reset_on_en }}. Upgrade to keep posting now.`,
    offer: 'Your founding offer ended with the trial. The plans are there at their usual price whenever you need more.',
    cta: 'Pick a plan',
    reactivate: 'Reactivate everything',
    reactivateLine: `Upgrade to {{ ${P}.trial_plan_name }} and everything comes back as it was: your paused accounts start publishing again and the posts still ahead go back on schedule at their times.`,
    manage: 'Choose your accounts',
    reason: 'You get this because your Antwork trial ended.',
  },
  es: {
    subject: 'Ya estás en Antwork Free',
    preheader: `${F.accounts} cuentas y ${F.postsPerMonth} posts al mes, sin coste.`,
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Tu prueba de {{ ` + P + `.trial_plan_name }} ha terminado y tu cuenta está en el plan Free: ${F.accounts} cuentas y ${F.postsPerMonth} posts al mes, sin coste. Las analíticas están en todos los planes de pago.`,
    paused: `{% if ${P}.accounts_paused > 0 %}${plural(`${P}.accounts_paused`, 'Tu cuenta más reciente está en pausa. Sigue conectada', `{{ ${P}.accounts_paused }} de tus cuentas más recientes están en pausa. Siguen conectadas`)}; elige qué ${F.accounts} siguen activas en la página de Conexiones, o mejora el plan para ${plural(`${P}.accounts_paused`, 'recuperarla', 'recuperarlas')}.{% endif %}`,
    drafts: `{% if ${P}.posts_moved_to_drafts == 1 %}1 post programado volvió{% else %}{{ ${P}.posts_moved_to_drafts }} posts programados volvieron{% endif %} a borradores{% if ${P}.posts_moved_over_cap > 0 %}: {{ ${P}.posts_moved_over_cap }} por superar los ${F.postsPerMonth} posts al mes del plan Free{% endif %}{% if ${P}.posts_moved_paused > 0 %}{% if ${P}.posts_moved_over_cap > 0 %} y {% else %}: {% endif %}{{ ${P}.posts_moved_paused }} por estar en cuentas en pausa{% endif %}. Conservan el texto, los archivos y la hora, y al mejorar el plan los que aún no han pasado vuelven a programarse solos.`,
    posts: `Este mes ya has programado o publicado {{ ${P}.posts_this_month }} posts, los ${F.postsPerMonth} del plan Free, así que los nuevos esperan hasta el {{ ${P}.posts_reset_on_es }}. Mejora el plan para seguir publicando ya.`,
    offer: 'Tu oferta fundadora terminó con la prueba. Los planes siguen ahí a su precio normal cuando necesites más.',
    cta: 'Elegir un plan',
    reactivate: 'Reactivar todo',
    reactivateLine: `Pasa a {{ ${P}.trial_plan_name }} y todo vuelve a estar como antes: tus cuentas en pausa vuelven a publicar y los posts que aún no han pasado se programan de nuevo a su hora.`,
    manage: 'Elegir tus cuentas',
    reason: 'Recibes esto porque terminó tu prueba de Antwork.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const upgrade = upgradeLink(locale, { campaign: CAMPAIGN, content: 'upgrade' })
  // Something was paused or moved: the button takes them back to the plan they
  // tried, which holds every account the trial had, and says it undoes the drop.
  const reactivateUrl = upgradeLink(locale, { campaign: CAMPAIGN, content: 'reactivate' }, `{{ ${P}.trial_plan_id }}`)
  const moved = `${P}.posts_moved_to_drafts > 0 or ${P}.accounts_paused > 0`
  const manage = homeLink(locale, 'connections', { campaign: CAMPAIGN, content: 'choose-accounts' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      emailText(c.paused),
      `{% if ${P}.posts_moved_to_drafts > 0 %}${emailText(c.drafts)}{% endif %}`,
      `{% if ${P}.posts_this_month >= ${P}.free_posts_per_month %}${emailText(c.posts)}{% endif %}`,
      `{% if ${OFFER_ENDED} %}${emailText(c.offer)}{% endif %}`,
      `{% if ${moved} %}${emailText(c.reactivateLine)}${emailButton(reactivateUrl, c.reactivate)}{% else %}${emailButton(upgrade, c.cta)}{% endif %}`,
      emailText(`<a href="${manage}">${c.manage}</a>`, { last: true }),
    ].join('\n'),
    text: [
      c.greeting, '', c.lead, '', c.paused, '',
      `{% if ${P}.posts_moved_to_drafts > 0 %}${c.drafts}\n\n{% endif %}{% if ${P}.posts_this_month >= ${P}.free_posts_per_month %}${c.posts}\n\n{% endif %}{% if ${OFFER_ENDED} %}${c.offer}\n\n{% endif %}{% if ${moved} %}${c.reactivateLine}\n\n${c.reactivate}: ${reactivateUrl}{% else %}${c.cta}: ${upgrade}{% endif %}`,
      `${c.manage}: ${manage}`,
    ].join('\n'),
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
