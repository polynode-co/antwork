import { emailButton, emailHeading, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { LIQUID_PLATFORM_NAME, bilingualEmail, withUtm, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

/**
 * Sent when a social token is about to die and only the user can fix it.
 *
 * The one lifecycle email that is not a milestone: reconnection recurs by design
 * — every 60 days on Instagram and Threads, annually on TikTok and Pinterest —
 * so its workflow masks per person AND platform on a 45-day TTL rather than the
 * three-year mask the other four use.
 *
 * Its copy is the only one that reads `event.properties`, which is why it lives
 * inline in the workflow rather than in the shared content library.
 *
 * No unsubscribe link: it is a service message about an account they rely on.
 */
const reconnectUrl = (locale: Locale) =>
  withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/workspace/{{ event.properties.workspace_id }}/socials`, {
    campaign: 'social-connection-expiring',
    content: 'reconnect',
  })

/** "expires in N days" or "has expired", decided per send. */
const EXPIRY_CLAUSE: Record<Locale, string> = {
  en: '{% if event.properties.days_left > 0 %}expires in {{ event.properties.days_left }} days{% else %}has expired{% endif %}',
  es: '{% if event.properties.days_left == 1 %}caduca en 1 día{% elsif event.properties.days_left > 0 %}caduca en {{ event.properties.days_left }} días{% else %}ha caducado{% endif %}',
}

/** The account's own name when the event carried one, else "this account". */
const accountRef = (fallback: string, { html }: { html: boolean }) =>
  html
    ? `{% if event.properties.account_name %}<strong style='color:#1A1A1A;font-weight:600;'>{{ event.properties.account_name }}</strong>{% else %}${fallback}{% endif %}`
    : `{% if event.properties.account_name %}{{ event.properties.account_name }}{% else %}${fallback}{% endif %}`

/** Only the reader can renew it: the platform requires their sign-in. */
const COPY = {
  en: {
    heading: `Your ${LIQUID_PLATFORM_NAME} connection ${EXPIRY_CLAUSE.en}`,
    lead: (ref: string) =>
      `Scheduled posts to ${ref} will fail until you reconnect. Only you can do it, and it takes ten seconds.`,
    fallback: 'this account',
    cta: `Reconnect ${LIQUID_PLATFORM_NAME}`,
    reply: 'Getting this more often than seems right? Reply, that is a bug I want to know about.',
    preheader: 'Ten seconds, and your scheduled posts keep going out.',
    reason: 'You get this because a connected account needs attention.',
  },
  es: {
    heading: `Tu conexión con ${LIQUID_PLATFORM_NAME} ${EXPIRY_CLAUSE.es}`,
    lead: (ref: string) =>
      `Los posts programados en ${ref} fallarán hasta que vuelvas a conectarla. Solo tú puedes hacerlo, y son diez segundos.`,
    fallback: 'esta cuenta',
    cta: `Volver a conectar ${LIQUID_PLATFORM_NAME}`,
    reply: '¿Te llega esto más a menudo de lo que parece normal? Responde, es un bug que quiero conocer.',
    preheader: 'Diez segundos y tus posts programados siguen publicándose.',
    reason: 'Recibes esto porque una cuenta conectada necesita tu atención.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const url = reconnectUrl(locale)
  return {
    subject: c.heading,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailHeading(c.heading),
      emailText(c.lead(accountRef(c.fallback, { html: true }))),
      emailButton(url, c.cta),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.heading,
      '',
      c.lead(accountRef(c.fallback, { html: false })),
      '',
      `${c.cta}: ${url}`,
      '',
      c.reply,
    ].join('\n'),
  }
}

export const socialConnectionExpiring: LifecycleEmail = {
  key: 'social-connection-expiring',
  name: 'Social connection expiring',
  target: {
    kind: 'hog_flow_action',
    id: '01a058ad-05b3-0000-a28d-bc85e0b2d6da',
    actionId: 'email_user',
  },
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    { campaign: 'social-connection-expiring', unsubscribe: false }
  ),
}
