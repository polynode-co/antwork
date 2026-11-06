import { emailButton, emailText } from '../../email-layout'
import type { Locale } from './blocks'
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
    subject: 'Your Facebook connected, but with no Page',
    preheader: 'Facebook only lets tools post to a Page. Here is the 2-minute fix.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: 'You tried connecting Facebook to Antwork, and Facebook sent back no Page to post to.',
    why: 'Facebook only lets tools like Antwork post to a <strong>Facebook Page</strong>, never to a personal profile. So the fix is to make sure Antwork can see a Page:',
    step1: `<strong>1.</strong> No Page yet? <a href="${CREATE_PAGE_URL}">Create one here</a>. It is free and takes a couple of minutes.`,
    step2: '<strong>2.</strong> Come back to Antwork and connect Facebook again.',
    step3:
      '<strong>3.</strong> When Facebook asks which Pages to share, <strong>tick your Page</strong>. If the Page belongs to a Business portfolio, say yes when Antwork asks for business access.',
    cta: 'Connect Facebook',
    reply: 'Still nothing? Reply and tell me what you see, I read every one.',
    reason: 'You get this because you connected Facebook to Antwork and no Page came through.',
  },
  es: {
    subject: 'Tu Facebook se conectó, pero sin página',
    preheader: 'Facebook solo deja publicar en una página. Así se arregla en 2 minutos.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: 'Intentaste conectar Facebook a Antwork y Facebook no devolvió ninguna página en la que publicar.',
    why: 'Facebook solo deja que herramientas como Antwork publiquen en una <strong>página de Facebook</strong>, nunca en un perfil personal. Así que hay que asegurarse de que Antwork vea una página:',
    step1: `<strong>1.</strong> ¿Aún no tienes página? <a href="${CREATE_PAGE_URL}">Créala aquí</a>. Es gratis y lleva un par de minutos.`,
    step2: '<strong>2.</strong> Vuelve a Antwork y conecta Facebook otra vez.',
    step3:
      '<strong>3.</strong> Cuando Facebook pregunte qué páginas compartir, <strong>marca tu página</strong>. Si la página pertenece a un portfolio empresarial, acepta cuando Antwork pida acceso empresarial.',
    cta: 'Conectar Facebook',
    reply: '¿Sigue sin salir? Responde y cuéntame qué ves, leo todos.',
    reason: 'Recibes esto porque conectaste Facebook a Antwork y no llegó ninguna página.',
  },
}

const stripTags = (html: string) => html.replace(/<a href="([^"]+)">([^<]+)<\/a>/g, '$2 ($1)').replace(/<[^>]+>/g, '')

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const url = connectLink(locale, 'facebook', { campaign: CAMPAIGN, content: 'reconnect-facebook' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      emailText(c.why),
      emailText(c.step1),
      emailText(c.step2),
      emailText(c.step3),
      emailButton(url, c.cta),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting,
      '',
      c.lead,
      '',
      stripTags(c.why),
      '',
      stripTags(c.step1),
      stripTags(c.step2),
      stripTags(c.step3),
      '',
      `${c.cta}: ${url}`,
      '',
      c.reply,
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
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
