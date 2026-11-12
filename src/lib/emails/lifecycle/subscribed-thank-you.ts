import { emailButtonSecondary, emailPanel, emailText } from '../../email-layout'
import { surfaceColors } from '../../colors'
import { PAID_PLANS, PAID_PLAN_NAMES } from '../../billing/entitlements'
import type { Locale } from './blocks'
import { bilingualEmail, liquidGreeting, withUtm, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'subscribed-thank-you'

/**
 * The ask as the line it wants: "“Antwork is ____”" over the button, in the
 * cream panel (antwork.pen, "Email v2 · A · Thank you for upgrading"). Not a
 * real field, which mail clients cannot submit; the button opens one.
 */
const quotePrompt = (start: string) =>
  `<p style="margin:0 0 8px;font-family:Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;font-size:16px;line-height:1.5;font-style:italic;color:${surfaceColors.inkMuted};">&ldquo;${start} <span style="display:inline-block;width:60%;border-bottom:1px solid ${surfaceColors.ruleStrong};">&nbsp;</span>&rdquo;</p>`

/**
 * The plan's customer-facing name from `pro_subscribed`'s `plan`, which is the
 * internal id (`builder` is Pro). Built from `PAID_PLAN_NAMES`, so a renamed
 * plan renames here too.
 */
function thanksLine(withPlan: (plan: string) => string, withoutPlan: string): string {
  const branches = PAID_PLANS.map(
    (id, i) => `{% ${i === 0 ? 'if' : 'elsif'} event.properties.plan == '${id}' %}${withPlan(PAID_PLAN_NAMES[id])}`
  ).join('')
  return `${branches}{% else %}${withoutPlan}{% endif %}`
}

const COPY = {
  en: {
    subject: 'Thank you',
    preheader: 'A short note to say thank you.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    thanks: thanksLine((p) => `Thank you for upgrading to ${p}. It really means a lot.`, 'Thank you for upgrading. It really means a lot.'),
    motivation:
      'Every post you send through Antwork pushes me to keep making it better. I hope it gives you more time for the work you enjoy most.',
    ask: 'One small favour, if you have a minute: how would you describe Antwork to a friend, in one line? I may quote it on the site, with your name or without it, as you choose.',
    quoteStart: 'Antwork is',
    cta: 'Write one line',
    close: 'Thank you for your support!',
    reason: 'You get this because you upgraded to a paid Antwork plan.',
  },
  es: {
    subject: 'Gracias',
    preheader: 'Una nota corta para darte las gracias.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    thanks: thanksLine((p) => `Gracias por pasarte a ${p}. De verdad, significa mucho.`, 'Gracias por pasarte a un plan de pago. De verdad, significa mucho.'),
    motivation:
      'Cada post que publicas con Antwork me empuja a seguir mejorándolo. Espero que te dé más tiempo para el trabajo que más disfrutas.',
    ask: 'Un pequeño favor, si tienes un minuto: ¿cómo le describirías Antwork a un amigo, en una frase? Puede que la cite en la web, con tu nombre o sin él, como prefieras.',
    quoteStart: 'Antwork es',
    cta: 'Escribir una frase',
    close: '¡Gracias por tu apoyo!',
    reason: 'Recibes esto porque te pasaste a un plan de pago de Antwork.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const quoteUrl = withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/testimonial`, {
    campaign: CAMPAIGN,
    content: 'quote-ask',
  })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.thanks),
      emailText(c.motivation),
      emailText(c.ask),
      emailPanel(quotePrompt(c.quoteStart) + emailButtonSecondary(quoteUrl, c.cta).replace('margin:8px 0 24px;', 'margin:8px 0 0;')),
      emailText(c.close, { last: true }),
    ].join('\n'),
    text: [c.greeting, '', c.thanks, '', c.motivation, '', c.ask, quoteUrl, '', c.close].join('\n'),
  }
}

/**
 * A plain thank-you from Iker, an hour after someone first pays
 * (`pro_subscribed`, captured once when a subscription goes live in
 * `src/lib/billing/pro-subscription.ts`). One ask, decided 2026-11-10 (#2643):
 * a one-line quote through `/testimonial`, stored in the self-hosted
 * testimonials (`src/lib/testimonials.ts`). Plan changes
 * (`plan_changed`) do not send it. The workflow waits the hour and masks per
 * person, so it goes once. Created as a draft; it sends nothing until enabled
 * in PostHog.
 */
export const subscribedThankYou: LifecycleEmail = {
  key: 'subscribed-thank-you',
  name: 'Billing — thank you for upgrading',
  target: { kind: 'hog_flow_action', id: '01a1b5dd-a550-0000-cdee-04feab8116a4', actionId: 'email_thank_you' },
  sender: 'iker',
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
