import { emailButton, emailEyebrow, emailHeading, emailHero, emailPanel, emailText } from '../../email-layout'
import { PAID_PLAN_NAMES, PLANS } from '../../billing/entitlements'
import { emailArrowLink, emailButtonWith, emailCheck, emailItem, emailSectionLabel, emailSmall } from '../parts'
import { plural, type Locale } from './blocks'
import { bilingualEmail, homeLink, upgradeLink, type LocalizedEmail } from './shell'
import {
  YEARLY_SAVE_PERCENT,
  draftReasons,
  keptReason,
  pitchedPlan,
  pitchedPrice,
  plainText,
  planFitLine,
  stoppedOnFreeItems,
  yearlyLinkLabel,
} from './trial-copy'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'pro-trial-ended'

/** `pro_trial_ended` from the trial sweep (`billing/pro-trial-sweep.ts`). */
const P = 'event.properties'

const F = PLANS.free

/** Had the founding offer, and it ran out with the trial: one line says so, nothing more. */
const OFFER_ENDED = `${P}.founding_offer_ended`

/**
 * The first month of a monthly plan is off for a few days from the trial's
 * end (`monthly_offer_active`, behind the `trial-end-monthly-offer` flag,
 * `billing/trial-end-offer.ts`): one line says what it costs, and for how long.
 */
const MONTHLY_OFFER = `${P}.monthly_offer_active and ${P}.offer_percent`
const OFF = `{{ ${P}.offer_percent }}`
const OFFER_DAYS = `${P}.monthly_offer_days`

const PAUSED = `${P}.accounts_paused`
/** This month already used Free's posts, so new ones wait. */
const AT_CAP = `${P}.posts_this_month >= ${P}.free_posts_per_month`
const MOVED = `${P}.posts_moved_to_drafts`
const ACCOUNTS = `${P}.accounts`

/** Undo the drop: the paused accounts, the moved posts, or both, named as they apply. */
const comesBack = (locale: Locale) =>
  locale === 'es'
    ? `{% if ${PAUSED} > 0 %}${plural(PAUSED, 'tu cuenta en pausa vuelve', 'tus cuentas en pausa vuelven')} a publicar{% endif %}{% if ${PAUSED} > 0 and ${MOVED} > 0 %} y {% endif %}{% if ${MOVED} > 0 %}${plural(MOVED, 'el post que aún no ha pasado se programa', 'los posts que aún no han pasado se programan')} de nuevo a su hora{% endif %}`
    : `{% if ${PAUSED} > 0 %}${plural(PAUSED, 'your paused account starts', 'your paused accounts start')} publishing again{% endif %}{% if ${PAUSED} > 0 and ${MOVED} > 0 %} and {% endif %}{% if ${MOVED} > 0 %}${plural(MOVED, 'the post still ahead goes', 'the posts still ahead go')} back on schedule at ${plural(MOVED, 'its time', 'their times')}{% endif %}`

const COPY = {
  en: {
    subject: 'You are on Antwork Free now',
    preheader: `${F.accounts} accounts and ${F.postsPerMonth} posts a month, still free.`,
    eyebrow: 'Billing · Your plan',
    title: "You're on Free now",
    moved: 'What moved',
    lead: `Your {{ ` + P + `.trial_plan_name }} trial has ended and your account is on <strong>Free: ${F.accounts} accounts and ${F.postsPerMonth} posts a month</strong>, at no cost.`,
    stopped: 'What stopped on Free',
    price: `<strong>${pitchedPlan(P, 'name')} is ${pitchedPrice('en', P, 'month')} a month</strong>, or ${pitchedPrice('en', P, 'year')} a year (save ${YEARLY_SAVE_PERCENT}%).`,
    yearly: yearlyLinkLabel('en', P),
    none: `You have not connected a social account yet. Free covers ${F.accounts}, so you can connect one and start posting without paying.`,
    paused: `{% if ${P}.paused_accounts_en != blank %}<strong>Paused: {{ ${P}.paused_accounts_en }}.</strong> Still active: {{ ${P}.kept_accounts_en }}${keptReason('en', P, 'past')}. Paused accounts stay connected but do not publish.{% else %}<strong>${plural(PAUSED, 'Your newest account is paused.', `{{ ${PAUSED} }} of your newest accounts are paused.`)}</strong> ${plural(PAUSED, 'It stays', 'They stay')} connected but ${plural(PAUSED, 'does', 'do')} not publish.{% endif %}`,
    drafts: `<strong>{% if ${MOVED} == 1 %}1 scheduled post went{% else %}{{ ${MOVED} }} scheduled posts went{% endif %} back to drafts</strong>${draftReasons('en', MOVED, `${P}.posts_moved_over_cap`, `${P}.posts_moved_paused`, 'drop')}. ${plural(MOVED, 'It keeps its', 'They keep their')} text, media and time.`,
    posts: `You have already scheduled or published {{ ${P}.posts_this_month }} posts this month, Free's ${F.postsPerMonth}, so <strong>new posts wait until {{ ${P}.posts_reset_on_en }}</strong>. Upgrade to keep posting now.`,
    offer: 'Your founding offer ended with the trial. The plans are there at their usual price whenever you need more.',
    monthlyOffer: `<strong>Your first month of ${PAID_PLAN_NAMES.builder} is ${OFF}% off for ${plural(OFFER_DAYS, '1 day', `{{ ${OFFER_DAYS} }} days`)}: {{ ${P}.monthly_offer_price_en }}, then {{ ${P}.monthly_offer_full_en }}/month.</strong> Pick a monthly plan by {{ ${P}.monthly_offer_ends_on_en }} and the discount is applied at checkout, no code needed.`,
    onFree: 'What still works on Free',
    allActive: `<strong>${plural(ACCOUNTS, 'Your account stays active', `Your {{ ${ACCOUNTS} }} accounts stay active`)}</strong>, because Free covers ${F.accounts}.`,
    publishes: `<strong>What still publishes:</strong> every post scheduled on an active account goes out at its time, and your AI keeps drafting, scheduling and publishing through Antwork as before.`,
    allowance: `<strong>${F.postsPerMonth} posts a month</strong> across your active accounts. You have used {{ ${P}.posts_this_month }} this month{% if ${P}.posts_reset_on_en != blank %}, and the count starts again on {{ ${P}.posts_reset_on_en }}{% endif %}.`,
    choose: `<strong>To change which ${F.accounts} publish:</strong> open the Connections page and press Choose active accounts. The others stay connected and keep their posts; they publish again once you choose them or upgrade.`,
    cta: `Continue with ${pitchedPlan(P, 'name')}`,
    connect: 'Connect your first account',
    orPlan: 'Or pick a plan',
    reactivate: 'Reactivate everything',
    reactivateLine: `Upgrade to ${pitchedPlan(P, 'name')} and everything comes back as it was: ${comesBack('en')}.`,
    manage: 'Choose your accounts',
    human: 'Something look wrong? Reply to this email. It goes to Iker, who reads every one.',
    reason: 'You get this because your Antwork trial ended.',
  },
  es: {
    subject: 'Ya estás en Antwork Free',
    preheader: `${F.accounts} cuentas y ${F.postsPerMonth} posts al mes, sin coste.`,
    eyebrow: 'Facturación · Tu plan',
    title: 'Ya estás en el plan Free',
    moved: 'Lo que ha cambiado',
    lead: `Tu prueba de {{ ` + P + `.trial_plan_name }} ha terminado y tu cuenta está en el <strong>plan Free: ${F.accounts} cuentas y ${F.postsPerMonth} posts al mes</strong>, sin coste.`,
    stopped: 'Lo que deja de funcionar en Free',
    price: `<strong>${pitchedPlan(P, 'name')} cuesta ${pitchedPrice('es', P, 'month')} al mes</strong>, o ${pitchedPrice('es', P, 'year')} al año (ahorras un ${YEARLY_SAVE_PERCENT}%).`,
    yearly: yearlyLinkLabel('es', P),
    none: `Todavía no has conectado ninguna red social. El plan Free incluye ${F.accounts}, así que puedes conectar una y empezar a publicar sin pagar.`,
    paused: `{% if ${P}.paused_accounts_es != blank %}<strong>En pausa: {{ ${P}.paused_accounts_es }}.</strong> ${plural(`${P}.kept_accounts`, 'Sigue activa', 'Siguen activas')}: {{ ${P}.kept_accounts_es }}${keptReason('es', P, 'past')}. Las cuentas en pausa siguen conectadas, pero no publican.{% else %}<strong>${plural(PAUSED, 'Tu cuenta más reciente está en pausa.', `{{ ${PAUSED} }} de tus cuentas más recientes están en pausa.`)}</strong> ${plural(PAUSED, 'Sigue conectada, pero no publica.', 'Siguen conectadas, pero no publican.')}{% endif %}`,
    drafts: `<strong>{% if ${MOVED} == 1 %}1 post programado volvió{% else %}{{ ${MOVED} }} posts programados volvieron{% endif %} a borradores</strong>${draftReasons('es', MOVED, `${P}.posts_moved_over_cap`, `${P}.posts_moved_paused`, 'drop')}. ${plural(MOVED, 'Conserva', 'Conservan')} el texto, los archivos y la hora.`,
    posts: `Este mes ya has programado o publicado {{ ${P}.posts_this_month }} posts, los ${F.postsPerMonth} del plan Free, así que <strong>los nuevos esperan hasta el {{ ${P}.posts_reset_on_es }}</strong>. Mejora el plan para seguir publicando ya.`,
    offer: 'Tu oferta fundadora terminó con la prueba. Los planes siguen ahí a su precio normal cuando necesites más.',
    monthlyOffer: `<strong>Tu primer mes de ${PAID_PLAN_NAMES.builder} tiene un ${OFF}% de descuento durante ${plural(OFFER_DAYS, '1 día', `{{ ${OFFER_DAYS} }} días`)}: {{ ${P}.monthly_offer_price_es }}, y después {{ ${P}.monthly_offer_full_es }} al mes.</strong> Elige un plan mensual antes del {{ ${P}.monthly_offer_ends_on_es }} y el descuento se aplica al pagar, sin código.`,
    onFree: 'Lo que sigue funcionando en Free',
    allActive: `<strong>${plural(ACCOUNTS, 'Tu cuenta sigue activa', `Tus {{ ${ACCOUNTS} }} cuentas siguen activas`)}</strong>, porque el plan Free incluye ${F.accounts}.`,
    publishes: `<strong>Lo que sigue publicándose:</strong> cada post programado en una cuenta activa sale a su hora, y tu IA sigue redactando, programando y publicando con Antwork como antes.`,
    allowance: `<strong>${F.postsPerMonth} posts al mes</strong> entre tus cuentas activas. Este mes llevas {{ ${P}.posts_this_month }}{% if ${P}.posts_reset_on_es != blank %}, y el contador vuelve a empezar el {{ ${P}.posts_reset_on_es }}{% endif %}.`,
    choose: `<strong>Para cambiar qué ${F.accounts} publican:</strong> abre la página de Conexiones y pulsa Elegir cuentas activas. Las demás siguen conectadas y conservan sus posts; vuelven a publicar cuando las eliges o mejoras el plan.`,
    cta: `Seguir con ${pitchedPlan(P, 'name')}`,
    connect: 'Conectar tu primera cuenta',
    orPlan: 'O elegir un plan',
    reactivate: 'Reactivar todo',
    reactivateLine: `Pasa a ${pitchedPlan(P, 'name')} y todo vuelve a estar como antes: ${comesBack('es')}.`,
    manage: 'Elegir tus cuentas',
    human: '¿Algo no cuadra? Responde a este correo. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque terminó tu prueba de Antwork.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  // The main button: a monthly Checkout of the plan they tried, named on it.
  // "Or pick a plan" (nothing connected) still opens the plan page to compare.
  const upgrade = upgradeLink(locale, { campaign: CAMPAIGN, content: 'upgrade' }, pitchedPlan(P, 'id'), 'month')
  const compare = upgradeLink(locale, { campaign: CAMPAIGN, content: 'upgrade' })
  // Something was paused or moved: the button takes them to the plan they
  // tried, or to the smallest that holds every account when the trial's plan
  // would keep some paused (`planFitLine`), and says it undoes the drop.
  const reactivateUrl = upgradeLink(locale, { campaign: CAMPAIGN, content: 'reactivate' }, pitchedPlan(P, 'id'), 'month')
  const moved = `${MOVED} > 0 or ${PAUSED} > 0`
  // Nothing connected: Free already covers what they need, so the ask is to connect.
  const empty = `${P}.accounts == 0`
  const connect = homeLink(locale, 'connections', { campaign: CAMPAIGN, content: 'connect' })
  const manage = homeLink(locale, 'connections', { campaign: CAMPAIGN, content: 'choose-accounts' })
  // `accounts` is new on the event (2026-11-06): an older event without it is not "empty".
  const isEmpty = `{% if ${P}.accounts != blank and ${empty} %}`
  // At least one account: the Free panel has something to say.
  const hasAccounts = `{% if ${ACCOUNTS} != blank and ${ACCOUNTS} > 0 %}`
  const noPaused = `${PAUSED} == blank or ${PAUSED} == 0`
  const onFreeText =
    `${hasAccounts}${c.onFree}\n{% if ${noPaused} %}- ${c.allActive}\n{% endif %}- ${c.publishes}\n` +
    `{% unless ${AT_CAP} %}- ${c.allowance}\n{% endunless %}{% if ${PAUSED} > 0 %}- ${c.choose}\n{% endif %}\n{% endif %}`
  // Before a paid button: what Free took away, then the plan's price, monthly and yearly.
  const yearlyUrl = upgradeLink(locale, { campaign: CAMPAIGN, content: 'upgrade-yearly' }, pitchedPlan(P, 'id'), 'year')
  const yearlyLink = emailArrowLink(yearlyUrl, c.yearly)
  const stopped = stoppedOnFreeItems(locale)
  const pitch = emailPanel(emailSectionLabel(c.stopped) + stopped.map((s) => emailItem(s)).join('')) + emailText(c.price)
  const pitchText = `${c.stopped}\n${stopped.map((s) => `- ${s}\n`).join('')}\n${c.price}\n\n`
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.title),
      emailText(c.lead),
      `{% if ${MONTHLY_OFFER} %}${emailText(c.monthlyOffer)}{% endif %}`,
      `${isEmpty}${emailText(c.none)}{% endif %}`,
      // What the drop did to this account, one row each, only the rows that apply.
      `{% if ${PAUSED} > 0 or ${MOVED} > 0 or ${AT_CAP} %}` +
        emailPanel(
          emailSectionLabel(c.moved) +
            `{% if ${PAUSED} > 0 %}${emailItem(c.paused)}{% endif %}` +
            `{% if ${MOVED} > 0 %}${emailItem(c.drafts)}{% endif %}` +
            `{% if ${AT_CAP} %}${emailItem(c.posts)}{% endif %}`
        ) +
        `{% endif %}`,
      // What Free still does for them (#3234), so the end of a trial need not stop their
      // publishing. Which accounts stay
      // active, how to change them, and what still goes out.
      `${hasAccounts}` +
        emailPanel(
          emailSectionLabel(c.onFree) +
            `{% if ${noPaused} %}${emailCheck(c.allActive)}{% endif %}` +
            emailCheck(c.publishes) +
            `{% unless ${AT_CAP} %}${emailCheck(c.allowance)}{% endunless %}` +
            `{% if ${PAUSED} > 0 %}${emailCheck(c.choose)}{% endif %}`
        ) +
        `{% endif %}`,
      `{% if ${OFFER_ENDED} %}${emailText(c.offer)}{% endif %}`,
      // "Choose your accounts" takes the slot beside the button when an
      // account was paused; the yearly link then goes on the line under it.
      `{% if ${moved} %}${planFitLine(locale, P, 'drop', (s) => emailText(s))}${emailText(c.reactivateLine)}${pitch}` +
        `{% if ${PAUSED} > 0 %}${emailButtonWith(emailButton(reactivateUrl, c.reactivate), emailArrowLink(manage, c.manage))}${emailSmall(yearlyLink)}{% else %}${emailButtonWith(emailButton(reactivateUrl, c.reactivate), yearlyLink)}{% endif %}` +
        `{% elsif ${P}.accounts != blank and ${empty} %}${emailButtonWith(emailButton(connect, c.connect), emailArrowLink(compare, c.orPlan))}` +
        `{% else %}${pitch}${emailButtonWith(emailButton(upgrade, c.cta), yearlyLink)}{% endif %}`,
    ].join('\n'),
    text: plainText(
      [
        c.title, '', c.lead, '',
        `{% if ${MONTHLY_OFFER} %}${c.monthlyOffer}\n\n{% endif %}${isEmpty}${c.none}\n\n{% endif %}{% if ${PAUSED} > 0 %}${c.paused}\n\n{% endif %}` +
          `{% if ${MOVED} > 0 %}${c.drafts}\n\n{% endif %}{% if ${AT_CAP} %}${c.posts}\n\n{% endif %}${onFreeText}{% if ${OFFER_ENDED} %}${c.offer}\n\n{% endif %}` +
          `{% if ${moved} %}${planFitLine(locale, P, 'drop', (s) => `${s}\n\n`)}${c.reactivateLine}\n\n${pitchText}${c.reactivate}: ${reactivateUrl}\n${c.yearly}: ${yearlyUrl}{% if ${PAUSED} > 0 %}\n${c.manage}: ${manage}{% endif %}` +
          `{% elsif ${P}.accounts != blank and ${empty} %}${c.connect}: ${connect}\n${c.orPlan}: ${compare}` +
          `{% else %}${pitchText}${c.cta}: ${upgrade}\n${c.yearly}: ${yearlyUrl}{% endif %}`,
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
  sender: 'billing',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    {
      campaign: CAMPAIGN,
      kind: 'system',
      hero: emailHero('trial-ended', 'Your Antwork Free plan: accounts and posts this month'),
      human: { en: COPY.en.human, es: COPY.es.human },
    }
  ),
}
