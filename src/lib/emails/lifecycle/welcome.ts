/**
 * The welcome email, in both locales.
 *
 * It used to be a Resend send fired by a `keepalive` fetch from the browser on
 * `onAuthStateChanged`, latched against double-sends by a Firestore transaction.
 * That trigger could only ever reach people who opened the web app, so the
 * accounts this product is repositioned around — the ones that come into
 * existence at the MCP OAuth token exchange and never load a page — got no
 * welcome at all, while already receiving the "signed up, never connected"
 * nudge from a workflow keyed on the same `sign_up` event.
 *
 * So it moved to that same trigger. PostHog's `trigger_masking` on
 * `{person.id}` does what `claimWelcomeEmail` did by hand, and the copy branches
 * on `signup_surface` rather than pretending everyone arrived through a browser.
 */
import { emailSignature, emailSignatureText, emailText } from '../../email-layout'
import { CLIENT_ROWS, PLATFORM_ROWS, linkSection, linkSectionText } from './blocks'
import { LIQUID_IS_MCP, LIQUID_UNSUBSCRIBE_URL, UNSUBSCRIBE_LABEL, liquidGreeting, lifecycleHtml } from './shell'
import type { LifecycleEmail } from './types'

interface WelcomeCopy {
  subject: string
  preheader: string
  greeting: string
  /** What Antwork is, in one line, for someone with no AI connected yet. */
  intro: string
  /** For someone who connected their AI on the way in. */
  introMcp: string
  accountsLabel: string
  aiLabel: string
  outro: string
  reply: string
  /** Footer: why this reader got it. */
  reason: string
  unsubscribe: string
}

const COPY: Record<'en' | 'es', WelcomeCopy> = {
  en: {
    subject: 'welcome to antwork',
    preheader: 'Two clicks and your AI can publish to your socials.',
    greeting: liquidGreeting((n) => `Hey ${n},`, 'Hey,'),
    intro: 'Antwork lets your AI publish, schedule and analyze your social posts. Two steps:',
    introMcp: 'Your AI is already connected. One step left:',
    accountsLabel: 'Connect a social account',
    aiLabel: 'Connect your AI',
    outro: 'Then ask your AI to write and publish a post.',
    reply: 'Questions? Just reply, I read every one.',
    reason: 'You get this because you signed up for Antwork.',
    unsubscribe: UNSUBSCRIBE_LABEL,
  },
  es: {
    subject: 'bienvenido a antwork',
    preheader: 'Dos clics y tu IA podrá publicar en tus redes.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    intro: 'Antwork permite a tu IA publicar, programar y analizar tus posts. Dos pasos:',
    introMcp: 'Tu IA ya está conectada. Te queda un paso:',
    accountsLabel: 'Conecta una red social',
    aiLabel: 'Conecta tu IA',
    outro: 'Después pide a tu IA que escriba y publique un post.',
    reply: '¿Dudas? Responde a este email, leo todos.',
    reason: 'Recibes esto porque te registraste en Antwork.',
    unsubscribe: 'Darse de baja',
  },
}

const CAMPAIGN = 'welcome'
const section = (label: string, rows: typeof PLATFORM_ROWS, locale: 'en' | 'es') =>
  linkSection(label, rows, locale, CAMPAIGN)
const textList = (label: string, rows: typeof PLATFORM_ROWS, locale: 'en' | 'es') =>
  linkSectionText(label, rows, locale, CAMPAIGN)

/** `{% if mcp %}a{% else %}b{% endif %}`, decided per send rather than per template. */
function branch(mcp: string, web: string): string {
  return `{% if ${LIQUID_IS_MCP} %}${mcp}{% else %}${web}{% endif %}`
}

function render(locale: 'en' | 'es'): { html: string; text: string } {
  const copy = COPY[locale]
  const n = (i: number, label: string) => `${i}. ${label}`

  // Someone who arrived through their AI gets only the accounts list: handing
  // them "connect your AI" is telling them to do the thing that put them here.
  const html = [
    emailText(copy.greeting),
    branch(emailText(copy.introMcp), emailText(copy.intro)),
    branch(
      section(copy.accountsLabel, PLATFORM_ROWS, locale),
      section(n(1, copy.accountsLabel), PLATFORM_ROWS, locale)
    ),
    `{% unless ${LIQUID_IS_MCP} %}`,
    section(n(2, copy.aiLabel), CLIENT_ROWS, locale),
    '{% endunless %}',
    emailText(copy.outro),
    emailText(copy.reply, { last: true }),
    emailSignature(locale),
  ].join('\n')

  const text = [
    copy.greeting,
    '',
    branch(copy.introMcp, copy.intro),
    '',
    branch(
      textList(copy.accountsLabel, PLATFORM_ROWS, locale),
      textList(n(1, copy.accountsLabel), PLATFORM_ROWS, locale)
    ),
    '',
    `{% unless ${LIQUID_IS_MCP} %}`,
    textList(n(2, copy.aiLabel), CLIENT_ROWS, locale),
    '',
    '{% endunless %}',
    copy.outro,
    '',
    copy.reply,
    '',
    emailSignatureText(locale),
    '',
    `${copy.unsubscribe}: ${LIQUID_UNSUBSCRIBE_URL}`,
  ].join('\n')

  return { html: lifecycleHtml(copy.preheader, html, {
      reason: copy.reason,
      campaign: CAMPAIGN,
      unsubscribeLabel: copy.unsubscribe,
    }), text }
}

export const welcomeEn: LifecycleEmail = {
  key: 'welcome-en',
  name: 'Welcome — English',
  target: {
    kind: 'hog_flow_action',
    id: '01a0615a-3b84-0000-4916-0eb0237696c0',
    actionId: 'email_en',
    libraryTemplateId: '01a06146-c51c-0000-b0ca-7af047b5a713',
  },
  subject: COPY.en.subject,
  preheader: COPY.en.preheader,
  ...render('en'),
}

export const welcomeEs: LifecycleEmail = {
  key: 'welcome-es',
  name: 'Welcome — Español',
  target: {
    kind: 'hog_flow_action',
    id: '01a0615a-3b84-0000-4916-0eb0237696c0',
    actionId: 'email_es',
    libraryTemplateId: '01a06146-e12e-0000-7e97-2608cf0e9fd2',
  },
  subject: COPY.es.subject,
  preheader: COPY.es.preheader,
  ...render('es'),
}
