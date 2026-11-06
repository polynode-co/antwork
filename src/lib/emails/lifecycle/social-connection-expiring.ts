import { emailButton, emailHeading, emailText, escapeHtml } from '../../email-layout'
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
  en: '{% if event.properties.days_left == 1 %}expires in 1 day{% elsif event.properties.days_left > 0 %}expires in {{ event.properties.days_left }} days{% else %}has expired{% endif %}',
  es: '{% if event.properties.days_left == 1 %}caduca en 1 día{% elsif event.properties.days_left > 0 %}caduca en {{ event.properties.days_left }} días{% else %}ha caducado{% endif %}',
}

/** The account's own name when the event carried one, else "this account". */
const accountRef = (fallback: string, { html }: { html: boolean }) =>
  html
    ? `{% if event.properties.account_name %}<strong style='color:#1A1A1A;font-weight:600;'>{{ event.properties.account_name }}</strong>{% else %}${fallback}{% endif %}`
    : `{% if event.properties.account_name %}{{ event.properties.account_name }}{% else %}${fallback}{% endif %}`

/**
 * `instagram_checkpoint` (a boolean, so the test needs no quotes: inside the
 * button's href they are HTML-escaped and Liquid would not parse them): Instagram is holding the account until its
 * owner clears a notice on instagram.com. The token is fine, so the expiry
 * copy ("has expired, reconnect") was wrong for it and reconnecting does not
 * help. Each field branches on it.
 */
const CHECKPOINT = 'event.properties.instagram_checkpoint'
const branch = (checkpoint: string, otherwise: string) =>
  `{% if ${CHECKPOINT} %}${checkpoint}{% else %}${otherwise}{% endif %}`

/** Only the reader can renew it: the platform requires their sign-in. */
const COPY = {
  en: {
    heading: branch(
      'Instagram wants you to check your account',
      `Your ${LIQUID_PLATFORM_NAME} connection ${EXPIRY_CLAUSE.en}`
    ),
    lead: (ref: string) =>
      branch(
        `Instagram is holding ${ref} until you log in at instagram.com and follow the notice there. Your Antwork connection is fine, so there is nothing to reconnect: once you clear it, scheduled posts go out again.`,
        `Scheduled posts to ${ref} will fail until you reconnect. Only you can do it, and it takes ten seconds.`
      ),
    fallback: 'this account',
    cta: branch('Open Instagram', `Reconnect ${LIQUID_PLATFORM_NAME}`),
    help: 'What each of Instagram\'s messages means, and what fixes it:',
    helpLink: 'Instagram disconnected my account',
    reply: 'Getting this more often than seems right? Reply, that is a bug I want to know about.',
    preheader: 'Ten seconds, and your scheduled posts keep going out.',
    reason: 'You get this because a connected account needs attention.',
  },
  es: {
    heading: branch(
      'Instagram quiere que revises tu cuenta',
      `Tu conexión con ${LIQUID_PLATFORM_NAME} ${EXPIRY_CLAUSE.es}`
    ),
    lead: (ref: string) =>
      branch(
        `Instagram tiene retenida ${ref} hasta que inicies sesión en instagram.com y sigas el aviso que verás allí. Tu conexión con Antwork funciona, así que no hay nada que reconectar: en cuanto lo resuelvas, los posts programados vuelven a publicarse.`,
        `Los posts programados en ${ref} fallarán hasta que vuelvas a conectarla. Solo tú puedes hacerlo, y son diez segundos.`
      ),
    fallback: 'esta cuenta',
    cta: branch('Abrir Instagram', `Volver a conectar ${LIQUID_PLATFORM_NAME}`),
    help: 'Qué significa cada mensaje de Instagram y cómo arreglarlo:',
    helpLink: 'Instagram ha desconectado mi cuenta',
    reply: '¿Te llega esto más a menudo de lo que parece normal? Responde, es un bug que quiero conocer.',
    preheader: 'Diez segundos y tus posts programados siguen publicándose.',
    reason: 'Recibes esto porque una cuenta conectada necesita tu atención.',
  },
}

/** Instagram only: its disconnections have four causes, explained on one docs page. */
const instagramOnly = (inner: string) => `{% if event.properties.platform == 'instagram' %}${inner}{% endif %}`

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const helpUrl = withUtm(
    `https://antwork.io${locale === 'es' ? '/es' : ''}/docs/troubleshooting/instagram-disconnected`,
    { campaign: 'social-connection-expiring', content: 'help' }
  )
  const url = branch('https://www.instagram.com/', reconnectUrl(locale))
  return {
    subject: c.heading,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailHeading(c.heading),
      emailText(c.lead(accountRef(c.fallback, { html: true }))),
      emailButton(url, c.cta),
      instagramOnly(
        emailText(
          `${c.help} <a href="${escapeHtml(helpUrl)}" style="color:#C2410C;font-weight:600;text-decoration:none;">${c.helpLink}</a>`
        )
      ),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.heading,
      '',
      c.lead(accountRef(c.fallback, { html: false })),
      '',
      `${c.cta}: ${url}`,
      '',
      instagramOnly(`${c.help} ${helpUrl}\n\n`) + c.reply,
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
