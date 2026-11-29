import { emailButton, emailEyebrow, emailHeading, emailPanel, emailText } from '../../email-layout'
import { PLANS } from '../../billing/entitlements'
import { emailArrowLink, emailButtonWith, emailItem, emailSectionLabel } from '../parts'
import type { Locale } from './blocks'
import { bilingualEmail, homeLink, liquidGreeting, upgradeLink, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'post-limit-reached'

/** `quota_limit_reached` with `quota: posts_per_cycle` (`recordQuotaOutcome`, `postLimitEmailProps`). */
const P = 'event.properties'

const LIMIT = `{{ ${P}.limit }}`
/**
 * The plan the refusal offered, as `limitReply('posts')` picks it: the one
 * they tried, else Pro. An event from before these properties shipped falls
 * back to Pro and its price.
 */
const PLAN_NAME = `{{ ${P}.upgrade_plan_name | default: 'Pro' }}`
const PLAN_ID = `{{ ${P}.upgrade_plan_id | default: 'pro' }}`
const PLAN_USD = `{{ ${P}.upgrade_plan_monthly_usd | default: ${PLANS.builder.monthlyUsd} }}`

const RESET = { en: `{{ ${P}.posts_reset_on_en }}`, es: `{{ ${P}.posts_reset_on_es }}` }
const hasReset = (locale: Locale) => `${P}.posts_reset_on_${locale} != blank`

const COPY = {
  en: {
    subject: `You have used this month's ${LIMIT} posts on Antwork Free`,
    preheader: `{% if ${hasReset('en')} %}New posts fit again from ${RESET.en}, or upgrade to keep posting now.{% else %}Upgrade to keep posting now, or free a slot.{% endif %}`,
    eyebrow: 'Billing · Your plan',
    title: "You've used this month's posts",
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `you have scheduled or published the <strong>${LIMIT} posts a month</strong> included in your Free plan, so Antwork could not schedule or publish the last one. Its draft is saved, with its text and media.`,
    options: 'What you can do',
    wait: `<strong>Wait.</strong> New posts fit again from <strong>${RESET.en}</strong>, and nothing you have already scheduled is affected.`,
    upgrade: `<strong>Upgrade.</strong> ${PLAN_NAME} has no monthly post limit, for $${PLAN_USD} a month.`,
    free: '<strong>Free a slot.</strong> Delete a post you have scheduled for the same month and another one fits in its place.',
    cta: `Continue with ${PLAN_NAME}`,
    posts: 'See your posts',
    once: 'This email goes out once a month at most.',
    human: 'Something look wrong? Reply to this email. It goes to Iker, who reads every one.',
    reason: 'You get this because your Antwork account reached its monthly post limit.',
  },
  es: {
    subject: `Has usado los ${LIMIT} posts de este mes en Antwork Free`,
    preheader: `{% if ${hasReset('es')} %}Los nuevos posts vuelven a caber desde el ${RESET.es}, o mejora el plan para seguir publicando ya.{% else %}Mejora el plan para seguir publicando ya, o libera un hueco.{% endif %}`,
    eyebrow: 'Facturación · Tu plan',
    title: 'Has usado los posts de este mes',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `has programado o publicado los <strong>${LIMIT} posts al mes</strong> que incluye tu plan Free, así que Antwork no pudo programar ni publicar el último. Su borrador está guardado, con el texto y los archivos.`,
    options: 'Qué puedes hacer',
    wait: `<strong>Esperar.</strong> Los nuevos posts vuelven a caber desde el <strong>${RESET.es}</strong>, y nada de lo que ya tienes programado cambia.`,
    upgrade: `<strong>Mejorar el plan.</strong> ${PLAN_NAME} no tiene límite mensual de posts, por ${PLAN_USD} $ al mes.`,
    free: '<strong>Liberar un hueco.</strong> Elimina un post que tengas programado para ese mismo mes y otro cabe en su lugar.',
    cta: `Seguir con ${PLAN_NAME}`,
    posts: 'Ver tus posts',
    once: 'Este correo llega como mucho una vez al mes.',
    human: '¿Algo no cuadra? Responde a este correo. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque tu cuenta de Antwork alcanzó su límite mensual de posts.',
  },
}

const plain = (html: string) => html.replace(/<[^>]+>/g, '')

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  // Straight to a monthly Checkout of the plan the refusal named, like the
  // link the user's AI was given (`checkoutUrl`).
  const upgrade = upgradeLink(locale, { campaign: CAMPAIGN, content: 'upgrade' }, PLAN_ID, 'month')
  const posts = homeLink(locale, 'posts', { campaign: CAMPAIGN, content: 'posts' })
  const ifReset = (s: string) => `{% if ${hasReset(locale)} %}${s}{% endif %}`
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.title),
      emailText(`${c.greeting} ${c.lead}`),
      emailPanel(
        emailSectionLabel(c.options) + ifReset(emailItem(c.wait)) + emailItem(c.upgrade) + emailItem(c.free)
      ),
      emailButtonWith(emailButton(upgrade, c.cta), emailArrowLink(posts, c.posts)),
      emailText(c.once),
    ].join('\n'),
    text: [
      c.title,
      '',
      plain(`${c.greeting} ${c.lead}`),
      '',
      `${ifReset(`${plain(c.wait)}\n`)}${plain(c.upgrade)}\n${plain(c.free)}`,
      '',
      `${c.cta}: ${upgrade}`,
      `${c.posts}: ${posts}`,
      '',
      c.once,
    ].join('\n'),
  }
}

/**
 * Sent when a Free account meets its monthly posts: `quota_limit_reached` with
 * `quota: posts_per_cycle`, which `commitPost` records on every refused
 * schedule or publish, from any surface (#2932). It goes to the billing owner,
 * whose posts the limit counts, with the day new posts fit again and a
 * one-step upgrade: the same three ways forward the refusal gives the user's
 * AI (`limitReply('posts')`).
 *
 * A refusal of a post dated in a later month that is already full carries
 * no reset day (`postLimitEmailProps`), so the "Wait" line drops out: waiting
 * makes no room in that month (#3603).
 *
 * Once per cycle is the workflow's trigger mask, `{person.id}-{event.properties.cycle_end}`
 * held 35 days: every later refusal in the same cycle is masked, and the next
 * cycle's end is a new key. Changing that hash resets every mask.
 *
 * The workflow was created as a draft on 2026-11-20 and sends nothing until
 * Iker enables it in PostHog, once this is on prd.
 */
export const postLimitReached: LifecycleEmail = {
  key: 'post-limit-reached',
  name: 'Billing — monthly post limit reached',
  target: {
    kind: 'hog_flow_action',
    id: '01a1f87a-9008-0000-9b46-8bd48626c196',
    actionId: 'email_post_limit_reached',
  },
  sender: 'billing',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    {
      campaign: CAMPAIGN,
      kind: 'system',
      human: { en: COPY.en.human, es: COPY.es.human },
    }
  ),
}
