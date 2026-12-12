import { emailButton, emailEyebrow, emailHeading, emailHero, emailPanel, emailText } from '../../email-layout'
import { PAID_PLAN_NAMES, PLANS } from '../../billing/entitlements'
import {
  BOX,
  emailArrowLink,
  emailBox,
  emailButtonWith,
  emailColumns,
  emailDivider,
  emailItem,
  emailSectionLabel,
  emailSmall,
  emailStats,
} from '../parts'
import { plural, type Locale } from './blocks'
import { bilingualEmail, upgradeLink, withUtm, type LocalizedEmail } from './shell'
import {
  FREE_KEEPS_CONTENT,
  outgrowsTrialPlan,
  pausedOnFreeLine,
  pitchedPlan,
  pitchedPrice,
  plainText,
  freeKeepsProAddsItems,
  planFitLine,
  planPricesLine,
  postsToDraftsLine,
  yearlyLinkLabel,
} from './trial-copy'
import { trialOfferBlock, trialOfferOn } from './trial-offer-block'
import { OFFER_PLACEMENT_PARAM } from '../../billing/offer-placement'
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
/** The open offer's own percentage (`offer_percent`): founding, Black Friday and launch offers differ. */
const OFF = `{{ ${P}.offer_percent }}`

/**
 * A yearly offer is still open (`founding_offer_active`): the founding offer,
 * any trial inside the Black Friday window (`PLANS.blackFridayOffer`,
 * 23-30 Nov) or a launch offer; the sweep sets the prop from
 * `activeYearlyOffer`, with that offer's percentage. The email then leads
 * with its last call; everyone else, and an event without the percentage,
 * gets the plain reminder.
 */
const OFFER = `${P}.founding_offer_active and ${P}.offer_percent`
const offerBranch = (offer: string, plain: string) => `{% if ${OFFER} %}${offer}{% else %}${plain}{% endif %}`

/**
 * The end's day on the reader's clock (`trial_end_on_*`), for the subject; an
 * event from before that property falls back to the UTC day.
 */
const END_DAY = {
  en: `{% if ${P}.trial_end_on_en != blank %}{{ ${P}.trial_end_on_en }}{% else %}{{ ${P}.trial_ends_on_en }}{% endif %}`,
  es: `{% if ${P}.trial_end_on_es != blank %}{{ ${P}.trial_end_on_es }}{% else %}{{ ${P}.trial_ends_on_es }}{% endif %}`,
}

/** The trial's first month off is open (`trial-offer-block.ts`): it leads, the yearly offer beside it. */
const MONTHLY_OFFER = trialOfferOn(P)

/**
 * `ENDING_NOTICE_DAYS` before the trial ends (day 5 of a sign-up's
 * `PLANS.trialDays`). Names the plan tried and what the reader actually
 * used, then straight away what Free does to that (accounts that pause,
 * posts that go back to drafts, or nothing), and only then the prices, so
 * the choice is about their own account rather than a feature list. The
 * deadline and each consequence are bold: a skim still gets them. Posts are counted over the trial (`posts_in_trial`),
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
 * The end is a time on the reader's clock, never "in N days": a count read
 * the next morning is already wrong.
 *
 * When more accounts are connected than the trial's plan holds
 * (`fits_trial_plan` false), a line names the smallest plan that keeps them
 * all, with its accounts and price, and the button opens that plan instead of
 * the trial's (`planFitLine`).
 */
/** What Free keeps and what Pro adds (#2641), as the two lists side by side. */
const keepsAdds = (locale: Locale) => freeKeepsProAddsItems(locale, `{{ ${P}.free_posts_per_month }}`)

/** Capitalise a list item for its own line ("2 accounts", "Unlimited posts"). */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * The review bonus is still open to this reader (`review_bonus_available`,
 * from the sweep, `billing/review-bonus.ts`): one closing line offers its
 * days for an honest testimonial.
 */
const REVIEW = `${P}.review_bonus_available and ${P}.review_bonus_days`

/** Something on Free differs from the trial: a paused account, a moved post, or posts past the cap. */
const CHANGES = `${P}.accounts_over_free > 0 or ${P}.posts_to_drafts > 0 or ${P}.posts_over_free > 0`

const COPY = {
  en: {
    subject: offerBranch(
      `Last call: ${OFF}% off your first year ends in ${plural(`${P}.founding_offer_days_left`, '1 day', `{{ ${P}.founding_offer_days_left }} days`)}`,
      `Your {{ ${P}.trial_plan_name }} trial ends ${END_DAY.en}: keep unlimited posts and analytics`
    ),
    preheader: offerBranch(
      'After that, Antwork is back to its usual price. Here is what you used, and what changes on Free.',
      'Here is what you used, and what changes on Free.'
    ),
    eyebrow: `Billing · Your {{ ${P}.trial_plan_name }} trial`,
    title: `Your ${TRIAL.en} ends on {{ ${P}.trial_end_at_en }}`,
    offer: `<strong>Last call: ${OFF}% off your first year ends in ${plural(`${P}.founding_offer_days_left`, '1 day', `{{ ${P}.founding_offer_days_left }} days`)}.</strong> Pick any yearly plan before then and the discount is applied at checkout, no code needed.`,
    used: `{% if ${P}.accounts > 0 %}During your trial you have scheduled or published ${plural(`${P}.posts_in_trial`, '1 post', `{{ ${P}.posts_in_trial }} posts`)}, and you have ${plural(`${P}.accounts`, '1 account', `{{ ${P}.accounts }} accounts`)} connected.{% else %}You have not connected a social account yet. Free covers ${F.accounts}, so you can still connect one and start posting without paying.{% endif %}`,
    soFar: 'Your trial so far',
    postsStat: plural(`${P}.posts_in_trial`, 'post scheduled or published', 'posts scheduled or published'),
    accountsStat: plural(`${P}.accounts`, 'account connected', 'accounts connected'),
    changes: 'What changes on Free',
    postsOver: `You posted more than Free's ${F.postsPerMonth} a month during the trial. On Free, once ${F.postsPerMonth} posts are scheduled or published in a month, <strong>new ones wait for the next month</strong>{% if ${P}.posts_this_month >= ${P}.free_posts_per_month %}: you have already used {{ ${P}.posts_this_month }} this month, so your next post would wait until {{ ${P}.posts_reset_on_en }}{% endif %}.`,
    nothing: `<strong>Nothing you have set up changes on Free</strong>: your accounts keep publishing and your scheduled posts stay scheduled.`,
    keepsLabel: 'Free keeps',
    addsLabel: `${PAID_PLAN_NAMES.builder} adds`,
    content: FREE_KEEPS_CONTENT.en,
    prices: planPricesLine('en', { proDetail: false }),
    cta: `{% if ${outgrowsTrialPlan(P)} %}Move to {{ ${P}.recommended_plan }}{% else %}Keep {{ ${P}.trial_plan_name }}{% endif %}`,
    perMonth: ` · ${pitchedPrice('en', P, 'month')}/month`,
    yearly: yearlyLinkLabel('en', P),
    review: `<strong>Get {{ ${P}.review_bonus_days }} more days: leave a review.</strong> Write a short, honest testimonial of Antwork, good or bad, and your trial runs {{ ${P}.review_bonus_days }} days longer. The days do not depend on what you write.`,
    reviewCta: 'Write a short testimonial',
    reviewSites: 'Or leave it on one of these sites, then press “I left my review” on the card in Antwork and the days are added:',
    alt: 'Happy on Free? You do not need to do anything.',
    human: 'Not sure which plan fits? Reply to this email. It goes to Iker, who reads every one.',
    reason: 'You get this because your Antwork trial is ending.',
  },
  es: {
    subject: offerBranch(
      `Última oportunidad: tu ${OFF}% de descuento en el primer año termina en ${plural(`${P}.founding_offer_days_left`, '1 día', `{{ ${P}.founding_offer_days_left }} días`)}`,
      `Tu prueba de {{ ${P}.trial_plan_name }} termina el ${END_DAY.es}: conserva posts ilimitados y analíticas`
    ),
    preheader: offerBranch(
      'Después, Antwork vuelve a su precio normal. Esto es lo que has usado y lo que cambia en el plan Free.',
      'Esto es lo que has usado y lo que cambia en el plan Free.'
    ),
    eyebrow: `Facturación · Tu prueba de {{ ${P}.trial_plan_name }}`,
    title: `Tu ${TRIAL.es} termina el {{ ${P}.trial_end_at_es }}`,
    offer: `<strong>Última oportunidad: tu ${OFF}% de descuento en el primer año termina en ${plural(`${P}.founding_offer_days_left`, '1 día', `{{ ${P}.founding_offer_days_left }} días`)}.</strong> Elige cualquier plan anual antes y el descuento se aplica al pagar, sin código.`,
    used: `{% if ${P}.accounts > 0 %}Durante tu prueba has programado o publicado ${plural(`${P}.posts_in_trial`, '1 post', `{{ ${P}.posts_in_trial }} posts`)}, y tienes ${plural(`${P}.accounts`, '1 cuenta conectada', `{{ ${P}.accounts }} cuentas conectadas`)}.{% else %}Todavía no has conectado ninguna red social. El plan Free incluye ${F.accounts}, así que puedes conectar una y empezar a publicar sin pagar.{% endif %}`,
    soFar: 'Tu prueba hasta ahora',
    postsStat: plural(`${P}.posts_in_trial`, 'post programado o publicado', 'posts programados o publicados'),
    accountsStat: plural(`${P}.accounts`, 'cuenta conectada', 'cuentas conectadas'),
    changes: 'Lo que cambia en el plan Free',
    postsOver: `En la prueba publicaste más de los ${F.postsPerMonth} posts al mes del plan Free. En el plan Free, cuando llegas a ${F.postsPerMonth} posts programados o publicados en un mes, <strong>los nuevos esperan al mes siguiente</strong>{% if ${P}.posts_this_month >= ${P}.free_posts_per_month %}: este mes ya llevas {{ ${P}.posts_this_month }}, así que tu próximo post esperaría hasta el {{ ${P}.posts_reset_on_es }}{% endif %}.`,
    nothing: `<strong>En el plan Free no cambia nada de lo que tienes</strong>: tus cuentas siguen publicando y tus posts programados siguen programados.`,
    keepsLabel: 'El plan Free mantiene',
    addsLabel: `${PAID_PLAN_NAMES.builder} añade`,
    content: FREE_KEEPS_CONTENT.es,
    prices: planPricesLine('es', { proDetail: false }),
    cta: `{% if ${outgrowsTrialPlan(P)} %}Pasar a {{ ${P}.recommended_plan }}{% else %}Mantener {{ ${P}.trial_plan_name }}{% endif %}`,
    perMonth: ` · ${pitchedPrice('es', P, 'month')}/mes`,
    yearly: yearlyLinkLabel('es', P),
    review: `<strong>Consigue {{ ${P}.review_bonus_days }} días más: deja tu opinión.</strong> Escribe una opinión breve y sincera sobre Antwork, buena o mala, y tu prueba dura {{ ${P}.review_bonus_days }} días más. Los días no dependen de lo que escribas.`,
    reviewCta: 'Escribir una opinión breve',
    reviewSites: 'O déjala en uno de estos sitios y después pulsa «Ya dejé mi opinión» en el aviso de Antwork para que se añadan los días:',
    alt: '¿Te basta el plan Free? No tienes que hacer nada.',
    human: '¿No sabes qué plan te encaja? Responde a este correo. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque tu prueba de Antwork está terminando.',
  },
}

const HUMAN = { en: COPY.en.human, es: COPY.es.human }

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const { keeps, adds } = keepsAdds(locale)
  const offerBlock = trialOfferBlock(locale, P, CAMPAIGN, 'ending')
  // The plan they tried, ready to check out, or the smallest one that holds
  // every connected account when the trial's would pause some (`planFitLine`).
  // Straight to Checkout: yearly while the founding offer is open (it only
  // discounts a yearly plan), else monthly.
  const url = upgradeLink(
    locale,
    { campaign: CAMPAIGN, content: 'pick-plan' },
    pitchedPlan(P, 'id'),
    `{% if ${OFFER} %}year{% else %}month{% endif %}`
  )
  // What Free does to this account, right after what they used. "Nothing
  // changes" only for someone with an account to keep: with none, the usage
  // line already says what to do.
  const consequences = (wrap: (s: string) => string) =>
    `{% if ${CHANGES} %}` +
    pausedOnFreeLine(locale, P, wrap) +
    postsToDraftsLine(locale, P, wrap) +
    `{% if ${P}.posts_over_free > 0 %}${wrap(c.postsOver)}{% endif %}` +
    `{% elsif ${P}.accounts > 0 %}${wrap(c.nothing)}{% endif %}`
  // The usage and what changes, in one panel; with no account and nothing
  // changing there is nothing to show, so the panel goes.
  const panel = emailPanel(
    `{% if ${P}.accounts > 0 %}` +
      emailSectionLabel(c.soFar) +
      emailStats([
        { value: `{{ ${P}.posts_in_trial }}`, label: c.postsStat },
        { value: `{{ ${P}.accounts }}`, label: c.accountsStat },
      ]) +
      emailDivider() +
      `{% endif %}` +
      emailSectionLabel(c.changes) +
      consequences((s) => emailItem(s))
  )
  // Without an offer, a second link beside the button: the same plan, yearly.
  const yearlyUrl = upgradeLink(locale, { campaign: CAMPAIGN, content: 'pick-plan-yearly' }, pitchedPlan(P, 'id'), 'year')
  // The review bonus's testimonial page, marked so it says the days do not
  // depend on the words, and so the visit counts as this email's click.
  const reviewUrl = withUtm(
    `https://antwork.io${locale === 'es' ? '/es' : ''}/testimonial?from=review-bonus&${OFFER_PLACEMENT_PARAM}=email`,
    { campaign: CAMPAIGN, content: 'review-bonus' }
  )
  // The external review sites (`REVIEW_BONUS_SITES`), when there are any: the
  // days for those are claimed on the card in the app.
  const SITES = `${P}.review_bonus_sites`
  const eachSite = (one: string) => `{% for site in ${SITES} %}${one}{% endfor %}`
  const sitesHtml =
    `{% if ${SITES}.size > 0 %}` +
    emailSmall(
      c.reviewSites +
        eachSite('<br>· <a href="{{ site.url }}" style="color:#C2410C;font-weight:600;">{{ site.name }}</a>')
    ) +
    `{% endif %}`
  const sitesText = `{% if ${SITES}.size > 0 %}\n\n${c.reviewSites}${eachSite('\n{{ site.name }}: {{ site.url }}')}{% endif %}`
  const list = (items: string[]) => items.map((i) => `<div style="margin:0 0 4px;">· ${cap(i)}</div>`).join('')
  const keepsBox = emailBox(emailSectionLabel(c.keepsLabel) + list(keeps) + `<div style="margin:0 0 4px;">· ${c.content}</div>`, { ...BOX.white, margin: '0' })
  const addsBox = emailBox(emailSectionLabel(c.addsLabel, '#C2410C') + list(adds), { ...BOX.peach, margin: '0' })
  const keepsText = `${c.keepsLabel}: ${keeps.join(', ')}. ${c.content}`
  const addsText = `${c.addsLabel}: ${adds.join(', ')}.`
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.title),
      // The first month off leads, with its own button and the yearly path
      // beside it; otherwise a yearly offer's last call.
      `{% if ${MONTHLY_OFFER} %}${offerBlock.html}{% elsif ${OFFER} %}${emailText(c.offer)}{% endif %}`,
      emailText(c.used),
      planFitLine(locale, P, 'notice', (s) => emailText(s), false),
      `{% if ${P}.accounts > 0 or ${CHANGES} %}${panel}{% endif %}`,
      // With the offer, every plan's price above the button. Without it, what
      // the paid plan adds leads, and the button carries its monthly price
      // with the yearly one beside it.
      offerBranch(
        emailColumns(keepsBox, addsBox) +
          emailSmall(c.prices) +
          '<div style="height:20px;line-height:20px;font-size:0;">&nbsp;</div>' +
          emailButtonWith(emailButton(url, c.cta), c.alt),
        emailColumns(addsBox, keepsBox) +
          emailButtonWith(emailButton(url, `${c.cta}${c.perMonth}`), emailArrowLink(yearlyUrl, c.yearly)) +
          emailSmall(c.alt)
      ),
      `{% if ${REVIEW} %}${emailText(c.review)}${emailButton(reviewUrl, c.reviewCta)}${sitesHtml}{% endif %}`,
    ].join('\n'),
    text: plainText(
      [
        c.title, '',
        `{% if ${MONTHLY_OFFER} %}${offerBlock.text}{% elsif ${OFFER} %}${c.offer}\n\n{% endif %}${c.used}`, '',
        `${planFitLine(locale, P, 'notice', (s) => `${s}\n\n`, false)}${consequences((s) => `${s}\n\n`)}` +
          offerBranch(
            `${keepsText}\n\n${addsText}\n\n${c.prices}\n\n${c.cta}: ${url}\n\n${c.alt}`,
            `${addsText}\n\n${keepsText}\n\n${c.cta}${c.perMonth}: ${url}\n${c.yearly}: ${yearlyUrl}\n\n${c.alt}`
          ) +
          `{% if ${REVIEW} %}\n\n${c.review}\n${c.reviewCta}: ${reviewUrl}${sitesText}{% endif %}`,
      ].join('\n')
    ),
  }
}

/** Sent on `pro_trial_ending`, which the hourly trial sweep fires `ENDING_NOTICE_DAYS` before the end. */
export const proTrialEnding: LifecycleEmail = {
  key: 'pro-trial-ending',
  name: 'Billing — trial ending',
  // A draft workflow in PostHog (pricing-v2), created 2026-10-29; enabled on launch day.
  target: { kind: 'hog_flow_action', id: '01a188ae-846d-0000-c921-8d7a3e163c19', actionId: 'email_trial_ending' },
  sender: 'billing',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    { campaign: CAMPAIGN, kind: 'system', hero: emailHero('trial-ending', 'A calendar page for the day your trial ends'), human: HUMAN }
  ),
}
