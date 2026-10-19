import { emailButton, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { LIQUID_PLATFORM_NAME, bilingualEmail, connectLink, liquidGreeting, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'connect-abandoned'

/** The platform slug the trigger event carries (`socials-tab.tsx`, `socials/connect-attempts.ts`). */
const PLATFORM = 'event.properties.platform'

/** `{% if instagram %}…{% else %}…{% endif %}`, decided per send. */
const instagramBranch = (instagram: string, other: string) =>
  `{% if ${PLATFORM} == 'instagram' %}${instagram}{% else %}${other}{% endif %}`

/**
 * Instagram fails differently: its own login
 * its usual dead end is a personal account: Meta's API only posts to a
 * Professional (Business or Creator) account linked to a Facebook Page. So
 * Instagram gets the fix spelled out; every other platform gets a plain retry.
 */
const COPY = {
  en: {
    subject: `Finish connecting your ${LIQUID_PLATFORM_NAME}`,
    preheader: 'Pick up where you left off. It takes a minute.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `You started connecting ${LIQUID_PLATFORM_NAME} to Antwork, but it did not finish.`,
    instagram:
      'Instagram only lets apps post to a Professional account (Business or Creator) linked to a Facebook Page, so a personal account stops halfway. To switch, open the Instagram app and go to Settings → Account type and tools → Switch to professional account, link it to your Facebook Page, then try again.',
    other: 'Usually a sign-in window closed early or a permission was left unticked. Trying again takes a minute.',
    cta: `Connect ${LIQUID_PLATFORM_NAME}`,
    ask: `Or ask your AI: “Connect my ${LIQUID_PLATFORM_NAME} to Antwork”. It replies with the link.`,
    reply: 'Still stuck? Reply and tell me what you see, I read every one.',
    reason: 'You get this because you started connecting an account to Antwork and it did not finish.',
  },
  es: {
    subject: `Termina de conectar tu ${LIQUID_PLATFORM_NAME}`,
    preheader: 'Retómalo donde lo dejaste. Es un minuto.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Empezaste a conectar ${LIQUID_PLATFORM_NAME} a Antwork, pero no llegó a terminarse.`,
    instagram:
      'Instagram solo deja publicar desde apps en una cuenta profesional (de empresa o de creador) vinculada a una página de Facebook, así que con una cuenta personal se queda a medias. Para cambiarla, abre la app de Instagram y ve a Configuración → Tipo de cuenta y herramientas → Cambiar a cuenta profesional, vincúlala a tu página de Facebook y vuelve a intentarlo.',
    other: 'Normalmente es una ventana de inicio de sesión cerrada antes de tiempo o un permiso sin marcar. Volver a intentarlo es un minuto.',
    cta: `Conectar ${LIQUID_PLATFORM_NAME}`,
    ask: `O pídeselo a tu IA: «Conecta mi ${LIQUID_PLATFORM_NAME} a Antwork». Te responde con el enlace.`,
    reply: '¿Sigues atascado? Responde y cuéntame qué ves, leo todos.',
    reason: 'Recibes esto porque empezaste a conectar una cuenta a Antwork y no llegó a terminarse.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const url = connectLink(locale, `{{ ${PLATFORM} }}`, { campaign: CAMPAIGN, content: 'restart-connect' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      emailText(instagramBranch(c.instagram, c.other)),
      emailButton(url, c.cta),
      emailText(c.ask),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting,
      '',
      c.lead,
      '',
      instagramBranch(c.instagram, c.other),
      '',
      `${c.cta}: ${url}`,
      '',
      c.ask,
      '',
      c.reply,
    ].join('\n'),
  }
}

/**
 * Sent when someone leaves a platform's sign-in without finishing the connect
 * (`social_connect_abandoned`, fired by the socials tab when they come back
 * with no outcome, or by the server sweep for an attempt still open after 30
 * minutes on any surface) and has connected nothing an hour later
 * (`social_account_connected` exits the workflow).
 *
 * The link restarts that exact connect rather than listing every platform:
 * they already chose one.
 */
export const connectAbandoned: LifecycleEmail = {
  key: 'connect-abandoned',
  name: 'Activation — connect abandoned',
  target: {
    kind: 'hog_flow_action',
    id: '01a153c5-ed64-0000-d26e-775dcb280a55',
    actionId: 'email_finish_connect',
  },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
