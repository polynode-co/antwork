import { emailEyebrow, emailHeading, emailHero, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { emailActions, emailActionsText, emailNumbered, noticePanel } from './notice-blocks'
import { bilingualEmail, connectLink, liquidGreeting, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'facebook-no-pages'

/** Meta's own page-creation flow, the same link the in-app recovery panel uses. */
const CREATE_PAGE_URL = 'https://www.facebook.com/pages/create'

/**
 * Facebook came back with zero Pages: the connect "worked" on Meta's side and
 * still left nothing to post to. Meta has not let any tool publish to a
 * personal profile since 2018, so the fix is never "try again" but "make a
 * Page, or tick the one you have". The in-app panel
 * (`facebook-page-recovery.tsx`) says this to people still on the page; this
 * email is for the ones who closed it.
 */
const COPY = {
  en: {
    eyebrow: 'Setup · Facebook',
    subject: 'Your Facebook connected, but with no Page',
    preheader: 'Facebook only lets tools post to a Page. Here is the 2-minute fix.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: 'you tried connecting Facebook to Antwork, and Facebook sent back no Page to post to. Facebook only lets tools like Antwork post to a Facebook Page, never to a personal profile.',
    fixHead: 'The 2-minute fix',
    steps: [
      'No Page yet? Create one. It is free and takes a couple of minutes.',
      'Come back to Antwork and connect Facebook again.',
      'When Facebook asks which Pages to share, <strong>tick your Page</strong>. If it belongs to a Business portfolio, say yes when Antwork asks for business access.',
    ],
    cta: 'Connect Facebook',
    createPage: 'Create a Page',
    human: 'Still nothing? Reply and tell me what you see. It goes to Iker, who reads every one.',
    reason: 'You get this because you connected Facebook to Antwork and no Page came through.',
  },
  es: {
    eyebrow: 'Configuración · Facebook',
    subject: 'Tu Facebook se conectó, pero sin página',
    preheader: 'Facebook solo deja publicar en una página. Así se arregla en 2 minutos.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: 'intentaste conectar Facebook a Antwork y Facebook no devolvió ninguna página en la que publicar. Facebook solo deja que herramientas como Antwork publiquen en una página de Facebook, nunca en un perfil personal.',
    fixHead: 'El arreglo de 2 minutos',
    steps: [
      '¿Aún no tienes página? Créala. Es gratis y lleva un par de minutos.',
      'Vuelve a Antwork y conecta Facebook otra vez.',
      'Cuando Facebook pregunte qué páginas compartir, <strong>marca tu página</strong>. Si pertenece a un portfolio empresarial, acepta cuando Antwork pida acceso empresarial.',
    ],
    cta: 'Conectar Facebook',
    createPage: 'Crear una página',
    human: '¿Sigue sin salir? Responde y cuéntame qué ves. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque conectaste Facebook a Antwork y no llegó ninguna página.',
  },
}

const stripTags = (html: string) => html.replace(/<[^>]+>/g, '')

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const url = connectLink(locale, 'facebook', { campaign: CAMPAIGN, content: 'reconnect-facebook' })
  const button = { href: url, label: c.cta }
  const create = { href: CREATE_PAGE_URL, label: c.createPage }
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.subject),
      emailText(`${c.greeting} ${c.lead}`),
      noticePanel({ head: c.fixHead, body: emailNumbered(c.steps) }),
      emailActions(button, create),
    ].join('\n'),
    text: [
      c.subject,
      '',
      `${c.greeting} ${c.lead}`,
      '',
      c.fixHead,
      ...c.steps.map((step, i) => `${i + 1}. ${stripTags(step)}`),
      '',
      emailActionsText(button, create),
    ].join('\n'),
  }
}

/**
 * Sent when a Facebook connect comes back with zero Pages
 * (`social_connect_failed`, reason `no_facebook_pages` or
 * `no_facebook_pages_retry_business`) and no Facebook account is connected two
 * hours later (`social_account_connected` with platform facebook exits the
 * workflow). Masked to one per person per 30 days: the same person often hits
 * this several times in a row.
 *
 * Since 2026-11-06 a plain connect with no Pages continues into business
 * access instead of failing, so in practice only `no_facebook_pages` (none
 * even with business access) triggers it.
 *
 * The workflow was created as a draft on 2026-11-06 and sends nothing until it
 * is enabled in PostHog.
 */
export const facebookNoPages: LifecycleEmail = {
  key: 'facebook-no-pages',
  name: 'Activation — Facebook connected with no Page',
  target: {
    kind: 'hog_flow_action',
    id: '01a1b0a6-717d-0000-1ceb-2207791ddc27',
    actionId: 'email_facebook_no_pages',
  },
  sender: 'antwork',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    {
      campaign: CAMPAIGN,
      kind: 'system',
      hero: emailHero('facebook-no-pages', 'A Facebook profile next to a Facebook Page'),
      human: { en: COPY.en.human, es: COPY.es.human },
    }
  ),
}
