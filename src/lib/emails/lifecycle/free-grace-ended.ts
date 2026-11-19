import { emailButton, emailHero, emailText } from '../../email-layout'
import { PLANS } from '../../billing/entitlements'
import { plural, type Locale } from './blocks'
import { bilingualEmail, liquidGreeting, withUtm, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

/**
 * After the end of the grace the plans migration gave its users
 * (`freeGraceEndsAt`): sent on `free_grace_ended`, which `sweepFreeGrace`
 * (`billing/pro-trial-sweep.ts`) fires within the hour after the end, once
 * `holdPostsOverFree` has moved the queued posts past Free's posts a month
 * (and any on an account Free pauses) to draft. The last-day email warned
 * them; this one says what happened, with the numbers the hold reported, so
 * nobody finds posts missing without a word.
 *
 * No offer: the founding offer ended at the same moment.
 */

const P = 'event.properties'
const F = PLANS.free
const CAMPAIGN = 'free-grace-ended'

const MOVED = `${P}.posts_moved_to_drafts`
const KEPT = `${P}.posts_kept_scheduled`

const when = (cond: string, text: string) => `{% if ${cond} %}${text}{% endif %}`

interface Copy {
  subject: string
  preheader: string
  greeting: string
  lead: string
  moved: string
  kept: string
  cta: string
  reply: string
  reason: string
}

const COPY: Record<Locale, Copy> = {
  en: {
    subject: "You're on Free now",
    preheader: `Unlimited posts ended yesterday. Free is ${F.accounts} accounts and ${F.postsPerMonth} posts a month.`,
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `A quick note from me: your unlimited posts ended yesterday, so your Antwork account is on Free now. That is ${F.accounts} accounts and ${F.postsPerMonth} posts a month.`,
    moved: `${plural(MOVED, '1 post that was', `{{ ${MOVED} }} posts that were`)} scheduled past Free's ${F.postsPerMonth} a month, or on an account Free pauses, ${plural(MOVED, 'is', 'are')} in your drafts now. Nothing is deleted: if you upgrade, the ones still ahead go back on the schedule at their original times.`,
    kept: `${plural(KEPT, 'Your other scheduled post still goes', `Your other {{ ${KEPT} }} scheduled posts still go`)} out as planned.`,
    cta: 'See plans',
    reply: 'Questions, or something looks wrong? Reply, I read every one.',
    reason: 'You get this because your account kept unlimited posts after our pricing change, and that ended yesterday.',
  },
  es: {
    subject: 'Ya estás en el plan Free',
    preheader: `Los posts ilimitados terminaron ayer. El plan Free son ${F.accounts} cuentas y ${F.postsPerMonth} posts al mes.`,
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Una nota rápida: tus posts ilimitados terminaron ayer, así que tu cuenta de Antwork ya está en el plan Free. Son ${F.accounts} cuentas y ${F.postsPerMonth} posts al mes.`,
    moved: `${plural(MOVED, '1 post que estaba programado', `{{ ${MOVED} }} posts que estaban programados`)} por encima de los ${F.postsPerMonth} al mes del plan Free, o en una cuenta que el plan Free pausa, ${plural(MOVED, 'está', 'están')} ahora en tus borradores. No se borra nada: si mejoras tu plan, los que aún estén por publicarse vuelven a programarse a su hora original.`,
    kept: `${plural(KEPT, 'Tu otro post programado se publica', `Tus otros {{ ${KEPT} }} posts programados se publican`)} como estaba previsto.`,
    cta: 'Ver planes',
    reply: '¿Dudas, o algo no cuadra? Responde, leo todos.',
    reason: 'Recibes esto porque tu cuenta mantuvo posts ilimitados tras nuestro cambio de precios, y eso terminó ayer.',
  },
}

/** One language of the email. Each count paragraph only for a reader it is true for. */
export function renderGraceEnded(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const url = withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/billing`, { campaign: CAMPAIGN, content: 'see-plans' })
  const blocks: Array<[string | null, string]> = [
    [null, c.greeting],
    [null, c.lead],
    [`${MOVED} > 0`, c.moved],
    [`${KEPT} > 0`, c.kept],
  ]
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      ...blocks.map(([cond, text]) => (cond ? when(cond, emailText(text)) : emailText(text))),
      emailButton(url, c.cta),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      blocks.map(([cond, text]) => (cond ? when(cond, `${text}\n\n`) : `${text}\n\n`)).join(''),
      `${c.cta}: ${url}\n\n`,
      c.reply,
    ].join(''),
  }
}

/** Sent on `free_grace_ended`, within the hour after `freeGraceEndsAt`. */
export const freeGraceEnded: LifecycleEmail = {
  key: 'free-grace-ended',
  name: 'Billing — unlimited posts ended (after)',
  // Created in PostHog 2026-11-19 as a draft, enabled once this merged.
  target: { kind: 'hog_flow_action', id: '01a1f497-3efc-0000-263e-822ad0db2940', actionId: 'email_free_grace_ended' },
  sender: 'iker',
  ...bilingualEmail(
    { en: renderGraceEnded('en'), es: renderGraceEnded('es') },
    { campaign: CAMPAIGN, hero: emailHero('grace-ended', 'A calendar page for the first day on Free') }
  ),
}
