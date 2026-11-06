import { emailButton, emailText } from '../../email-layout'
import { PLANS } from '../../billing/entitlements'
import { plural, type Locale } from './blocks'
import { bilingualEmail, liquidGreeting, upgradeLink, type LocalizedEmail } from './shell'
import { OFFER_PERCENT, planPricesLine, postsToDraftsLine } from './trial-copy'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'pro-trial-ending'

/** What the trial sweep measured (`pro_trial_ending`, `billing/pro-trial-sweep.ts`). */
const P = 'event.properties'

/**
 * "7-day Business trial": the length when the sweep knows it (`trial_days`),
 * and always the plan that was tried (`trial_plan_name`). Both are event
 * properties, because the trial can be any paid plan and the migration's
 * trial is longer than a sign-up's.
 */
const TRIAL = {
  en: `{% if ${P}.trial_days %}{{ ${P}.trial_days }}-day {% endif %}{{ ${P}.trial_plan_name }} trial`,
  es: `prueba de {{ ${P}.trial_plan_name }}{% if ${P}.trial_days %} de {{ ${P}.trial_days }} días{% endif %}`,
}

const F = PLANS.free
const OFF = OFFER_PERCENT

/**
 * The founding offer is still open (`founding_offer_active`): the migrated
 * users, whose offer ends with this trial. The email then leads with its
 * last call; everyone else gets the plain reminder.
 */
const OFFER = `${P}.founding_offer_active`
const offerBranch = (offer: string, plain: string) => `{% if ${OFFER} %}${offer}{% else %}${plain}{% endif %}`

/**
 * `ENDING_NOTICE_DAYS` before the trial ends (day 5 of a sign-up's
 * `PLANS.trialDays`). Names the plan tried and what the reader actually
 * used, against what Free keeps, so the choice is about their own account
 * rather than a feature list. Posts are counted over the trial (`posts_in_trial`),
 * not the calendar month, and more than Free's monthly cap gets a line saying
 * new posts would wait, and until when if this month is already used up.
 * Accounts above Free's 2 get a line
 * saying exactly what happens to them. When the drop moves queued posts back
 * to draft (over Free's monthly posts, or on an account that pauses), a line
 * gives this reader's exact numbers (`postsToDraftsLine`); without any, the
 * lines are left out. With the
 * founding offer still open, the subject and the first line are its last
 * call.
 *
 * The end is a date, never "in N days": the sweep runs once a day, so the
 * notice lands anywhere from one to two days before the end, and a count
 * read the next morning is already wrong.
 */
const COPY = {
  en: {
    subject: offerBranch(
      `Last call: ${OFF}% off your first year ends in ${plural(`${P}.founding_offer_days_left`, '1 day', `{{ ${P}.founding_offer_days_left }} days`)}`,
      'Your Antwork trial ends on {{ ' + P + '.trial_ends_on_en }}'
    ),
    preheader: offerBranch(
      'After that, Antwork is back to its usual price. Here is what you used, and what Free keeps.',
      'Here is what you used, and what Free keeps.'
    ),
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    offer: `Last call: ${OFF}% off your first year ends in ${plural(`${P}.founding_offer_days_left`, '1 day', `{{ ${P}.founding_offer_days_left }} days`)}. Pick any yearly plan before then and the discount is applied at checkout, no code needed.`,
    lead: `Your ${TRIAL.en} ends on {{ ` + P + '.trial_ends_on_en }}.',
    used: `During your trial you have scheduled or published ${plural(`${P}.posts_in_trial`, '1 post', `{{ ${P}.posts_in_trial }} posts`)}, and you have ${plural(`${P}.accounts`, '1 account', `{{ ${P}.accounts }} accounts`)} connected.`,
    postsOver: `That is more than Free's ${F.postsPerMonth} posts a month. On Free, once ${F.postsPerMonth} posts are scheduled or published in a month, new ones have to wait for the next month{% if ${P}.posts_this_month >= ${P}.free_posts_per_month %}: you have already used {{ ${P}.posts_this_month }} this month, so your next post would wait until {{ ${P}.posts_reset_on_en }}{% endif %}.`,
    free: `Free keeps ${F.accounts} accounts and {{ ` + P + `.free_posts_per_month }} posts a month, without analytics. ${planPricesLine('en')}`,
    paused: '{% if ' + P + `.accounts_over_free > 0 %}On Free, ${plural(`${P}.accounts_over_free`, 'your newest account is paused: it stays connected but stops publishing', `your {{ ${P}.accounts_over_free }} newest accounts are paused: they stay connected but stop publishing`)} until you upgrade or choose which ${F.accounts} stay active.{% endif %}`,
    cta: 'Keep {{ ' + P + '.trial_plan_name }}',
    alt: 'Happy on Free? You do not need to do anything.',
    reason: 'You get this because your Antwork trial is ending.',
  },
  es: {
    subject: offerBranch(
      `Última oportunidad: tu ${OFF}% de descuento en el primer año termina en ${plural(`${P}.founding_offer_days_left`, '1 día', `{{ ${P}.founding_offer_days_left }} días`)}`,
      'Tu prueba de Antwork termina el {{ ' + P + '.trial_ends_on_es }}'
    ),
    preheader: offerBranch(
      'Después, Antwork vuelve a su precio normal. Esto es lo que has usado y lo que mantiene el plan Free.',
      'Esto es lo que has usado y lo que mantiene el plan Free.'
    ),
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    offer: `Última oportunidad: tu ${OFF}% de descuento en el primer año termina en ${plural(`${P}.founding_offer_days_left`, '1 día', `{{ ${P}.founding_offer_days_left }} días`)}. Elige cualquier plan anual antes y el descuento se aplica al pagar, sin código.`,
    lead: `Tu ${TRIAL.es} termina el {{ ` + P + '.trial_ends_on_es }}.',
    used: `Durante tu prueba has programado o publicado ${plural(`${P}.posts_in_trial`, '1 post', `{{ ${P}.posts_in_trial }} posts`)}, y tienes ${plural(`${P}.accounts`, '1 cuenta conectada', `{{ ${P}.accounts }} cuentas conectadas`)}.`,
    postsOver: `Son más de los ${F.postsPerMonth} posts al mes del plan Free. En el plan Free, cuando llegas a ${F.postsPerMonth} posts programados o publicados en un mes, los nuevos esperan al mes siguiente{% if ${P}.posts_this_month >= ${P}.free_posts_per_month %}: este mes ya llevas {{ ${P}.posts_this_month }}, así que tu próximo post esperaría hasta el {{ ${P}.posts_reset_on_es }}{% endif %}.`,
    free: `El plan Free mantiene ${F.accounts} cuentas y {{ ` + P + `.free_posts_per_month }} posts al mes, sin analíticas. ${planPricesLine('es')}`,
    paused: '{% if ' + P + `.accounts_over_free > 0 %}En el plan Free, ${plural(`${P}.accounts_over_free`, 'tu cuenta más reciente se pausa: sigue conectada pero deja de publicar', `tus {{ ${P}.accounts_over_free }} cuentas más recientes se pausan: siguen conectadas pero dejan de publicar`)} hasta que mejores el plan o elijas qué ${F.accounts} siguen activas.{% endif %}`,
    cta: 'Mantener {{ ' + P + '.trial_plan_name }}',
    alt: '¿Te basta el plan Free? No tienes que hacer nada.',
    reason: 'Recibes esto porque tu prueba de Antwork está terminando.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  // The plan they tried, ready on `/billing`.
  const url = upgradeLink(locale, { campaign: CAMPAIGN, content: 'pick-plan' }, `{{ ${P}.trial_plan_id }}`)
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      `{% if ${OFFER} %}${emailText(c.offer)}{% endif %}`,
      emailText(c.lead),
      emailText(c.used),
      `{% if ${P}.posts_over_free > 0 %}${emailText(c.postsOver)}{% endif %}`,
      emailText(c.free),
      emailText(c.paused),
      postsToDraftsLine(locale, P, (s) => emailText(s)),
      emailButton(url, c.cta),
      emailText(c.alt, { last: true }),
    ].join('\n'),
    text: [
      c.greeting, '',
      `{% if ${OFFER} %}${c.offer}\n\n{% endif %}${c.lead}`, '',
      c.used, '', `{% if ${P}.posts_over_free > 0 %}${c.postsOver}\n\n{% endif %}${c.free}`, '', c.paused, '',
      `${postsToDraftsLine(locale, P, (s) => `${s}\n\n`)}${c.cta}: ${url}`, '',
      c.alt,
    ].join('\n'),
  }
}

/** Sent on `pro_trial_ending`, which the daily trial sweep fires `ENDING_NOTICE_DAYS` before the end. */
export const proTrialEnding: LifecycleEmail = {
  key: 'pro-trial-ending',
  name: 'Billing — trial ending',
  // A draft workflow in PostHog (pricing-v2), created 2026-10-29; enabled on launch day.
  target: { kind: 'hog_flow_action', id: '01a188ae-846d-0000-c921-8d7a3e163c19', actionId: 'email_trial_ending' },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
