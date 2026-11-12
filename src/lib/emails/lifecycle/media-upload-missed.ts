import { emailButton, emailEyebrow, emailHeading, emailHero, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { emailTag, noticePanel } from './notice-blocks'
import {
  LIQUID_PLATFORM_NAME,
  bilingualEmail,
  fillSlots,
  homeLink,
  liquidGreeting,
  liquidMediaWord,
  withUtm,
  type LocalizedEmail,
} from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'media-upload-missed'
const PLATFORM_SLUG = 'event.properties.platform'
/** Plain slots, filled after escaping so the Liquid's quotes survive. */
const SLOT = 'PLATFORMNAMESLOT'
const MEDIA_SLOT = 'MEDIAWORDSLOT'
const fill = (locale: Locale) => (rendered: string) =>
  fillSlots(rendered, { [SLOT]: LIQUID_PLATFORM_NAME, [MEDIA_SLOT]: liquidMediaWord(PLATFORM_SLUG, { locale }) })

/** The client that tried, from the person's last MCP connection. */
const IS_CLAUDE = "person.properties.mcp_client_name contains 'Claude'"

/** The draft in the composer with its media picker open; uploads work there from any browser. */
function mediaLink(locale: Locale): string {
  const compose = withUtm(
    `https://antwork.io${locale === 'es' ? '/es' : ''}/workspace/{{ event.properties.workspace_id }}/compose?postId={{ event.properties.post_id }}&focus=media`,
    { campaign: CAMPAIGN, content: 'media' }
  )
  const fallback = homeLink(locale, 'posts', { campaign: CAMPAIGN, content: 'media-list' })
  return `{% if event.properties.post_id and event.properties.workspace_id %}${compose}{% else %}${fallback}{% endif %}`
}

/**
 * Sent about twenty minutes after an AI asked for an upload address for a
 * draft and no file arrived (`media_upload_missed`, `src/lib/media/upload-miss.ts`).
 * The user is usually still in the conversation, so the one button is the
 * draft with its media picker open.
 *
 * The tip is per client, because the failure is: claude.ai's sandbox reaches
 * only the domains the user allowed; ChatGPT's sandbox has no internet, and a
 * file attached to the chat goes in through `add_media(file=)` instead.
 */
const COPY = {
  en: {
    eyebrow: `Draft · ${SLOT}`,
    subject: 'Your file did not reach Antwork',
    preheader: 'Your caption is saved. Add the file from any browser, phone included.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `your AI tried to add a ${MEDIA_SLOT} to your ${SLOT} draft, but the file never reached Antwork. The caption is saved, so the only thing missing is the ${MEDIA_SLOT}. Add it from your computer or your phone:`,
    panelHead: `${SLOT} draft`,
    saved: 'caption saved',
    missing: `${MEDIA_SLOT} missing`,
    cta: `Add your ${MEDIA_SLOT}`,
    tipClaude:
      'For next time: Claude can only send files to sites you allow. Add api.antwork.io under Settings > Capabilities and it can attach them itself.',
    tipOther: 'For next time: attaching the file directly in the chat usually lets your AI add it to the post.',
    human: 'Still stuck? Reply and tell me what happened. It goes to Iker, who reads every one.',
    reason: 'You get this because your AI tried to add a file to a draft in Antwork and the file did not arrive.',
  },
  es: {
    eyebrow: `Borrador · ${SLOT}`,
    subject: 'Tu archivo no llegó a Antwork',
    preheader: 'Tu texto está guardado. Añade el archivo desde cualquier navegador, también el móvil.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `tu IA intentó añadir ${MEDIA_SLOT} a tu borrador de ${SLOT}, pero el archivo no llegó a Antwork. El texto está guardado, así que solo falta ${MEDIA_SLOT}. Añádelo desde el ordenador o el móvil:`,
    panelHead: `Borrador de ${SLOT}`,
    saved: 'texto guardado',
    missing: `falta ${MEDIA_SLOT}`,
    cta: `Añade tu ${MEDIA_SLOT}`,
    tipClaude:
      'Para la próxima: Claude solo puede enviar archivos a los sitios que permitas. Añade api.antwork.io en Ajustes > Capacidades y podrá adjuntarlos él mismo.',
    tipOther: 'Para la próxima: adjuntar el archivo directamente en el chat suele permitir que tu IA lo añada al post.',
    human: '¿Sigues atascado? Responde y cuéntame qué pasó. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque tu IA intentó añadir un archivo a un borrador en Antwork y el archivo no llegó.',
  },
}

const clientTip = (claude: string, other: string) => `{% if ${IS_CLAUDE} %}${claude}{% else %}${other}{% endif %}`

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const f = fill(locale)
  const url = mediaLink(locale)
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      f(emailEyebrow(c.eyebrow)),
      emailHeading(c.subject),
      f(emailText(`${c.greeting} ${c.lead}`)),
      f(noticePanel({ head: c.panelHead, body: `${emailTag(c.saved, 'ok')} ${emailTag(c.missing, 'danger')}` })),
      f(emailButton(url, c.cta)),
      clientTip(emailText(c.tipClaude, { last: true }), emailText(c.tipOther, { last: true })),
    ].join('\n'),
    text: [
      c.subject,
      '',
      f(`${c.greeting} ${c.lead}`),
      '',
      f(`${c.cta}: ${url}`),
      '',
      clientTip(c.tipClaude, c.tipOther),
    ].join('\n'),
  }
}

/**
 * Sent once per person per 7 days on `media_upload_missed` (workflow
 * "Activation — media upload missed", one email step). No wait or exit: the
 * event is only captured when the post still has no media twenty minutes on.
 *
 * The workflow was created as a draft on 2026-11-07 and sends nothing until it
 * is enabled in PostHog.
 */
export const mediaUploadMissed: LifecycleEmail = {
  key: 'media-upload-missed',
  name: 'Activation — media upload missed',
  target: {
    kind: 'hog_flow_action',
    id: '01a1b62e-d43a-0000-c49f-d8640ef96286',
    actionId: 'email_media_upload_missed',
  },
  sender: 'antwork',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    {
      campaign: CAMPAIGN,
      kind: 'system',
      hero: emailHero('media-upload-missed', 'A draft waiting for its photo'),
      human: { en: COPY.en.human, es: COPY.es.human },
    }
  ),
}
