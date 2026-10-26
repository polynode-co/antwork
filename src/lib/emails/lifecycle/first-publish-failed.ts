import { emailButton, emailHeading, emailText, escapeHtml } from '../../email-layout'
import type { Locale } from './blocks'
import { LIQUID_PLATFORM_NAME, bilingualEmail, homeLink, withUtm, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'first-publish-failed'
const P = LIQUID_PLATFORM_NAME
const REASON = 'event.properties.reason'
const is = (...reasons: string[]) => reasons.map((r) => `${REASON} == '${r}'`).join(' or ')

/**
 * One line per failure class, matching what the publish route itself advises
 * (`PublishFailureReason` and each branch's `actionableAdvice` in
 * `src/app/api/posts/publish/[platform]/route.ts`):
 *
 * - `token_invalid` / `account_unhealthy`: the connection died, so reconnect.
 * - `account_disconnected`: the post points at a released account, and
 *   reconnecting makes a NEW account document, so the post has to be moved.
 * - `account_unpaid`: the account was added but its checkout never finished.
 * - `daily_cap`: Antwork's own per-account daily limit (`DAILY_POST_CAP`), so
 *   schedule it for later.
 * - `platform_rejected`: the platform refused this post; the posts page shows
 *   the error and its advice on the failed row (`attention-panel.tsx`).
 * - anything else (`transient` on its last attempt, `already_failed`,
 *   `no_text`, ...): open the post.
 *
 * Read before all of those, `failure_kind == 'ours'` (`failureKind`): the
 * failure was Antwork's, whatever `reason` says: our own X spend cap, for
 * one, fails a post as `token_invalid`, and the email would tell its owner to
 * reconnect a working account. With `auto_retry` the cron is already retrying
 * it (`isRecoverableOnOurSide`), so the email says so instead of asking.
 */
interface ReasonCopy {
  ours: string
  oursRetry: string
  reconnect: (link: (label: string) => string) => string
  disconnected: string
  unpaid: (link: (label: string) => string) => string
  dailyCap: string
  rejected: string
  other: string
}

interface FailedCopy {
  subject: string
  preheader: string
  lines: ReasonCopy
  cta: string
  help: string
  helpLink: string
  reply: string
  reason: string
}

const COPY: Record<Locale, FailedCopy> = {
  en: {
    subject: `Your ${P} post did not go out`,
    preheader: 'What happened, and how to get it out.',
    lines: {
      ours: `This one is on Antwork's side, not yours: your ${P} connection is fine, so there is nothing to reconnect. Open the post and publish it again in a little while.`,
      oursRetry: `This one is on Antwork's side, not yours: your ${P} connection is fine. We are fixing it, and Antwork will publish the post for you as soon as it works again. If it has not gone out within a day, it stays in your posts to reschedule.`,
      reconnect: (link) =>
        `Your ${P} connection stopped working, so Antwork could not post for you. ${link('Reconnect it')}, then publish or schedule the post again.`,
      disconnected: `The post is attached to a ${P} account that was disconnected. Open the post, switch it to a connected account, and schedule it again.`,
      unpaid: (link) =>
        `Adding that ${P} account was never finished, so it cannot publish yet. ${link('Finish adding it')}, then publish or schedule the post again.`,
      dailyCap: `That ${P} account already reached the most posts Antwork sends to one account in 24 hours. Open the post and schedule it for later.`,
      rejected: `${P} refused the post. Open it in Antwork: the reason is on the post, along with what to change.`,
      other: 'Open it in Antwork to see what happened and try again.',
    },
    cta: 'Open your posts',
    help: 'Why posts fail, per platform, and what fixes them:',
    helpLink: 'Why posts fail',
    reply: 'Not sure what went wrong? Reply and tell me, I read every one.',
    reason: 'You get this because a post of yours in Antwork failed to publish.',
  },
  es: {
    subject: `Tu post de ${P} no se ha publicado`,
    preheader: 'Qué ha pasado y cómo publicarlo.',
    lines: {
      ours: `Esta vez el fallo es de Antwork, no tuyo: tu conexión con ${P} funciona, así que no hay nada que reconectar. Abre el post y publícalo de nuevo dentro de un rato.`,
      oursRetry: `Esta vez el fallo es de Antwork, no tuyo: tu conexión con ${P} funciona. Lo estamos arreglando y Antwork publicará el post por ti en cuanto vuelva a funcionar. Si no ha salido en un día, se queda en tus posts para reprogramarlo.`,
      reconnect: (link) =>
        `Tu conexión con ${P} dejó de funcionar, así que Antwork no pudo publicar por ti. ${link('Vuelve a conectarla')} y después publica o programa el post de nuevo.`,
      disconnected: `El post está asociado a una cuenta de ${P} que se desconectó. Abre el post, cámbialo a una cuenta conectada y vuelve a programarlo.`,
      unpaid: (link) =>
        `No terminaste de añadir esa cuenta de ${P}, así que todavía no puede publicar. ${link('Termina de añadirla')} y después publica o programa el post de nuevo.`,
      dailyCap: `Esa cuenta de ${P} ya alcanzó el máximo de posts que Antwork publica en una cuenta en 24 horas. Abre el post y prográmalo para más tarde.`,
      rejected: `${P} rechazó el post. Ábrelo en Antwork: el motivo aparece en el propio post, junto con lo que hay que cambiar.`,
      other: 'Ábrelo en Antwork para ver qué ha pasado y volver a intentarlo.',
    },
    cta: 'Abrir tus posts',
    help: 'Los motivos más habituales, por plataforma, y cómo arreglarlos:',
    helpLink: 'Por qué fallan los posts',
    reply: '¿No sabes qué ha fallado? Responde y cuéntamelo, leo todos.',
    reason: 'Recibes esto porque un post tuyo en Antwork no se pudo publicar.',
  },
}

/** `{% if reconnect %}…{% elsif … %}…{% else %}…{% endif %}`, decided per send. */
function reasonBranch(lines: Record<keyof ReasonCopy, string>): string {
  return [
    `{% if event.properties.failure_kind == 'ours' %}{% if event.properties.auto_retry %}${lines.oursRetry}{% else %}${lines.ours}{% endif %}`,
    `{% elsif ${is('token_invalid', 'account_unhealthy')} %}${lines.reconnect}`,
    `{% elsif ${is('account_disconnected')} %}${lines.disconnected}`,
    `{% elsif ${is('account_unpaid')} %}${lines.unpaid}`,
    `{% elsif ${is('daily_cap')} %}${lines.dailyCap}`,
    `{% elsif ${is('platform_rejected')} %}${lines.rejected}`,
    `{% else %}${lines.other}{% endif %}`,
  ].join('')
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const connectionsUrl = homeLink(locale, 'connections', { campaign: CAMPAIGN, content: 'reconnect' })
  const postsUrl = homeLink(locale, 'posts', { campaign: CAMPAIGN, content: 'open-posts' })
  // `/docs/troubleshooting/post-failed`: the reasons a post fails.
  const helpUrl = withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/docs/troubleshooting/post-failed`, {
    campaign: CAMPAIGN,
    content: 'help',
  })
  const htmlLink = (label: string) =>
    `<a href="${escapeHtml(connectionsUrl)}" style="color:#C2410C;font-weight:600;text-decoration:none;">${label}</a>`
  const textLink = (label: string) => `${label} (${connectionsUrl})`
  const lines = (link: (label: string) => string) => ({
    ours: c.lines.ours,
    oursRetry: c.lines.oursRetry,
    reconnect: c.lines.reconnect(link),
    disconnected: c.lines.disconnected,
    unpaid: c.lines.unpaid(link),
    dailyCap: c.lines.dailyCap,
    rejected: c.lines.rejected,
    other: c.lines.other,
  })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailHeading(c.subject),
      emailText(reasonBranch(lines(htmlLink))),
      emailButton(postsUrl, c.cta),
      emailText(
        `${c.help} <a href="${escapeHtml(helpUrl)}" style="color:#C2410C;font-weight:600;text-decoration:none;">${c.helpLink}</a>`
      ),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.subject,
      '',
      reasonBranch(lines(textLink)),
      '',
      `${c.cta}: ${postsUrl}`,
      '',
      `${c.help} ${helpUrl}`,
      '',
      c.reply,
    ].join('\n'),
  }
}

/**
 * Sent when one of someone's posts fails to publish for good. The key and
 * campaign keep the old "first" name so UTM history stays continuous.
 *
 * Before this, a failed publish told nobody outside the app: the post row
 * turns red on the posts page, and a scheduled post fails while its author is
 * somewhere else. The connection-expiry email covers a token that is about to
 * die; this covers the post that already did not go out, whatever the cause.
 *
 * Triggers on `post_publish_failed` with `retryable` false, so a transient
 * attempt that Cloud Tasks will retry does not send it; masked per person and
 * platform for 24h, so one dead token failing 20 posts sends one email. No
 * unsubscribe link, like the expiry notice: it is about a post they asked to
 * go out. Settings → Notifications turns it off (`notify_publish_failed`).
 */
export const firstPublishFailed: LifecycleEmail = {
  key: 'first-publish-failed',
  name: 'Service — first publish failed',
  // Workflow "Publish failed"; the prd deploy's sync writes the copy.
  target: { kind: 'hog_flow_action', id: '01a1349f-e323-0000-3445-60e16d23e769', actionId: 'email_user' },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN, unsubscribe: false }),
}
