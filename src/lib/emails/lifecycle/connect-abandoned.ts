import { emailButton, emailEyebrow, emailHeading, emailHero, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { emailSteps, noticePanel, panelText } from './notice-blocks'
import { LIQUID_PLATFORM_NAME, bilingualEmail, connectLink, liquidGreeting, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'connect-abandoned'

/** The platform slug the trigger event carries (`socials-tab.tsx`, `socials/connect-attempts.ts`). */
const PLATFORM = 'event.properties.platform'

/** `{% if instagram %}…{% elsif tiktok %}…{% else %}…{% endif %}`, decided per send. */
const platformBranch = (instagram: string, tiktok: string, other: string) =>
  `{% if ${PLATFORM} == 'instagram' %}${instagram}{% elsif ${PLATFORM} == 'tiktok' %}${tiktok}{% else %}${other}{% endif %}`

/**
 * Instagram's usual dead end is a personal account: Business Login for Instagram only
 * connects a Professional (Business or Creator) account, and needs no Facebook
 * Page (same fact as `connectRequirements.instagram` in platform-rules.json).
 * So Instagram gets the fix spelled out; every other platform gets a plain retry.
 *
 * TikTok too (#3547): its abandons are a stop on TikTok's own page, which
 * never sent the reader back (no callback reached us in any of them), and
 * the usual wall there is TikTok's web log-in, separate from the phone app.
 */
const COPY = {
  en: {
    eyebrow: `Setup · ${LIQUID_PLATFORM_NAME}`,
    subject: `Finish connecting your ${LIQUID_PLATFORM_NAME}`,
    preheader: 'Pick up where you left off. It takes a minute.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `you started connecting ${LIQUID_PLATFORM_NAME} to Antwork, but it did not finish.`,
    whyHead: `Why ${LIQUID_PLATFORM_NAME} stops`,
    instagram:
      'Instagram only connects a Professional account (Business or Creator), so a personal account stops on Instagram’s own sign-in screen. Switching is free and needs no Facebook Page. In the Instagram app:',
    steps: ['Settings', 'Account type and tools', 'Switch to professional account'],
    then: 'Then come back and connect again.',
    tiktok:
      'TikTok did not send you back to Antwork, which usually means its log-in page stopped you. TikTok on the web has its own log-in, separate from the app: log in at tiktok.com in your browser first (on a computer, TikTok’s QR code log-in works with the TikTok app on your phone), then connect again. Or open the link below on your phone.',
    other: 'Usually a sign-in window closed early or a permission was left unticked. Trying again takes a minute.',
    cta: `Connect ${LIQUID_PLATFORM_NAME}`,
    ask: `Or ask your AI: “Connect my ${LIQUID_PLATFORM_NAME} to Antwork”. It replies with the link.`,
    human: 'Still stuck? Reply and tell me what you see. It goes to Iker, who reads every one.',
    reason: 'You get this because you started connecting an account to Antwork and it did not finish.',
  },
  es: {
    eyebrow: `Configuración · ${LIQUID_PLATFORM_NAME}`,
    subject: `Termina de conectar tu ${LIQUID_PLATFORM_NAME}`,
    preheader: 'Retómalo donde lo dejaste. Es un minuto.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `empezaste a conectar ${LIQUID_PLATFORM_NAME} a Antwork, pero no llegó a terminarse.`,
    whyHead: `Por qué se para ${LIQUID_PLATFORM_NAME}`,
    instagram:
      'Instagram solo conecta cuentas profesionales (de empresa o de creador), así que con una cuenta personal se queda en la pantalla de inicio de sesión de Instagram. Cambiarla es gratis y no necesita página de Facebook. En la app de Instagram:',
    steps: ['Configuración', 'Tipo de cuenta y herramientas', 'Cambiar a cuenta profesional'],
    then: 'Después vuelve y conéctala otra vez.',
    tiktok:
      'TikTok no te devolvió a Antwork, lo que suele significar que te paró su página de inicio de sesión. TikTok en la web tiene su propio inicio de sesión, aparte de la app: inicia sesión primero en tiktok.com en tu navegador (en un ordenador, el inicio de sesión con código QR de TikTok funciona con la app de TikTok de tu móvil) y vuelve a conectarla. O abre el enlace de abajo en tu móvil.',
    other: 'Normalmente es una ventana de inicio de sesión cerrada antes de tiempo o un permiso sin marcar. Volver a intentarlo es un minuto.',
    cta: `Conectar ${LIQUID_PLATFORM_NAME}`,
    ask: `O pídeselo a tu IA: «Conecta mi ${LIQUID_PLATFORM_NAME} a Antwork». Te responde con el enlace.`,
    human: '¿Sigues atascado? Responde y cuéntame qué ves. Le llega a Iker, que los lee todos.',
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
      emailEyebrow(c.eyebrow),
      emailHeading(c.subject),
      emailText(`${c.greeting} ${c.lead}`),
      noticePanel({
        head: c.whyHead,
        body: platformBranch(
          [panelText(c.instagram), emailSteps(c.steps), panelText(c.then, { last: true })].join('\n'),
          panelText(c.tiktok, { last: true }),
          panelText(c.other, { last: true })
        ),
      }),
      emailButton(url, c.cta),
      emailText(c.ask, { last: true }),
    ].join('\n'),
    text: [
      c.subject,
      '',
      `${c.greeting} ${c.lead}`,
      '',
      platformBranch(`${c.instagram} ${c.steps.join(' → ')}. ${c.then}`, c.tiktok, c.other),
      '',
      `${c.cta}: ${url}`,
      '',
      c.ask,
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
  sender: 'antwork',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    {
      campaign: CAMPAIGN,
      kind: 'system',
      hero: emailHero('connect-abandoned', 'A connection that paused halfway'),
      human: { en: COPY.en.human, es: COPY.es.human },
    }
  ),
}
