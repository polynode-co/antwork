import { emailText } from '../../email-layout'
import { INSTAGRAM_FIRST_ROWS, linkSection, linkSectionText, type LinkRow, type Locale } from './blocks'
import { bilingualEmail, liquidGreeting, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'signed-up-never-connected'

/**
 * Every platform, Instagram first, with Facebook named "Facebook Page": profiles
 * cannot be posted to through Meta's API, only Pages can, and the row says so
 * where the reader is choosing (antwork.pen, "Email v2 · A · Signed up, never
 * connected"). It used to be a paragraph of its own under the list.
 */
const FACEBOOK_PAGE: Record<Locale, string> = { en: 'Facebook Page', es: 'Página de Facebook' }
const rows = (locale: Locale): LinkRow[] =>
  INSTAGRAM_FIRST_ROWS.map((row) => (row.label === 'Facebook' ? { ...row, label: FACEBOOK_PAGE[locale] } : row))

/**
 * One step, said once. The old copy ("has nothing to post to yet. Pick one")
 * never said what connecting gets you. This says it: the AI learns the voice from the
 * account's own recent posts (`get_post_context`), and nothing goes out
 * without them.
 */
const COPY = {
  en: {
    subject: 'Connect the account you post on most',
    preheader: 'Connect one account and your AI can draft for it in your voice.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: 'One step gets Antwork working for you: connect the account you post on most. Each link opens that platform’s sign-in.',
    label: 'Connect the account you post on most',
    after:
      'Once it is connected, your AI drafts posts in your own voice, learned from your recent posts there. Nothing is published until you say so.',
    reply: 'Stuck on something? Reply and tell me, I read every one.',
    reason: 'You get this because you signed up for Antwork and have not connected an account.',
  },
  es: {
    subject: 'Conecta la cuenta en la que más publicas',
    preheader: 'Conecta una cuenta y tu IA podrá escribir borradores con tu voz.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: 'Un solo paso pone Antwork a trabajar para ti: conecta la cuenta en la que más publicas. Cada enlace abre el inicio de sesión de esa red.',
    label: 'Conecta la cuenta en la que más publicas',
    after:
      'Una vez conectada, tu IA escribe borradores con tu propia voz, aprendida de tus posts recientes en esa cuenta. No se publica nada hasta que tú lo digas.',
    reply: '¿Te has atascado en algo? Responde y cuéntamelo, leo todos.',
    reason: 'Recibes esto porque te registraste en Antwork y aún no has conectado ninguna cuenta.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      linkSection(c.label, rows(locale), locale, CAMPAIGN),
      emailText(c.after),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting,
      '',
      c.lead,
      '',
      linkSectionText(c.label, rows(locale), locale, CAMPAIGN),
      '',
      c.after,
      '',
      c.reply,
    ].join('\n'),
  }
}

/**
 * Sent when someone creates an account and connects nothing within 24 hours.
 *
 * The top of the activation funnel, and the only one of the four that can reach
 * this group: the other three all trigger on an action that already happened.
 * The workflow exits on any sign of life, so it only lands on people who
 * genuinely did nothing.
 */
export const signedUpNeverConnected: LifecycleEmail = {
  key: 'signed-up-never-connected',
  name: 'Activation — signed up, never connected',
  // The workflow step is what sends; the library copy is only what new steps clone from.
  target: {
    kind: 'hog_flow_action',
    id: '01a0340a-ec0c-0000-9814-136d8920d601',
    actionId: 'email_user',
    libraryTemplateId: '01a03464-2128-0000-3000-cd12fe31202d',
  },
  sender: 'iker',
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
