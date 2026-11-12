import { emailEyebrow, emailHeading, emailHero, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { emailActions, emailActionsText, emailTag, noticePanel } from './notice-blocks'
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
  reconnect: string
  disconnected: string
  unpaid: string
  dailyCap: string
  rejected: string
  other: string
}

interface FailedCopy {
  eyebrow: string
  subject: string
  preheader: string
  lines: ReasonCopy
  /** The status tag on the panel, one per line above. */
  tags: ReasonCopy
  panelHead: string
  cta: string
  reconnectCta: string
  unpaidCta: string
  helpLink: string
  human: string
  reason: string
}

const COPY: Record<Locale, FailedCopy> = {
  en: {
    eyebrow: `Your post · ${P}`,
    subject: `Your ${P} post did not go out`,
    preheader: 'What happened, and how to get it out.',
    lines: {
      ours: `This one is on Antwork's side, not yours: your ${P} connection is fine, so there is nothing to reconnect. Open the post and publish it again in a little while.`,
      oursRetry: `This one is on Antwork's side, not yours: your ${P} connection is fine. We are fixing it, and Antwork will publish the post for you as soon as it works again. If it has not gone out within a day, it stays in your posts to reschedule.`,
      reconnect: `Your ${P} connection stopped working, so Antwork could not post for you. Reconnect it, then publish or schedule the post again.`,
      disconnected: `The post is attached to a ${P} account that was disconnected. Open the post, switch it to a connected account, and schedule it again.`,
      unpaid: `Adding that ${P} account was never finished, so it cannot publish yet. Finish adding it, then publish or schedule the post again.`,
      dailyCap: `That ${P} account already reached the most posts Antwork sends to one account in 24 hours. Open the post and schedule it for later.`,
      rejected: `${P} refused the post. Open it in Antwork: the reason is on the post, along with what to change.`,
      other: 'Open it in Antwork to see what happened and try again.',
    },
    tags: {
      ours: "on Antwork's side",
      oursRetry: 'Antwork is retrying',
      reconnect: 'connection expired',
      disconnected: 'account disconnected',
      unpaid: 'account not finished',
      dailyCap: 'daily limit reached',
      rejected: `refused by ${P}`,
      other: 'did not go out',
    },
    panelHead: `${P} post`,
    cta: 'Open your posts',
    reconnectCta: `Reconnect ${P}`,
    unpaidCta: `Finish adding ${P}`,
    helpLink: 'Why posts fail',
    human: 'Stuck? Reply to this email. It goes to Iker, who reads every one.',
    reason: 'You get this because a post of yours in Antwork failed to publish.',
  },
  es: {
    eyebrow: `Tu post · ${P}`,
    subject: `Tu post de ${P} no se ha publicado`,
    preheader: 'Qué ha pasado y cómo publicarlo.',
    lines: {
      ours: `Esta vez el fallo es de Antwork, no tuyo: tu conexión con ${P} funciona, así que no hay nada que reconectar. Abre el post y publícalo de nuevo dentro de un rato.`,
      oursRetry: `Esta vez el fallo es de Antwork, no tuyo: tu conexión con ${P} funciona. Lo estamos arreglando y Antwork publicará el post por ti en cuanto vuelva a funcionar. Si no ha salido en un día, se queda en tus posts para reprogramarlo.`,
      reconnect: `Tu conexión con ${P} dejó de funcionar, así que Antwork no pudo publicar por ti. Vuelve a conectarla y después publica o programa el post de nuevo.`,
      disconnected: `El post está asociado a una cuenta de ${P} que se desconectó. Abre el post, cámbialo a una cuenta conectada y vuelve a programarlo.`,
      unpaid: `No terminaste de añadir esa cuenta de ${P}, así que todavía no puede publicar. Termina de añadirla y después publica o programa el post de nuevo.`,
      dailyCap: `Esa cuenta de ${P} ya alcanzó el máximo de posts que Antwork publica en una cuenta en 24 horas. Abre el post y prográmalo para más tarde.`,
      rejected: `${P} rechazó el post. Ábrelo en Antwork: el motivo aparece en el propio post, junto con lo que hay que cambiar.`,
      other: 'Ábrelo en Antwork para ver qué ha pasado y volver a intentarlo.',
    },
    tags: {
      ours: 'fallo de Antwork',
      oursRetry: 'Antwork lo reintenta',
      reconnect: 'conexión caducada',
      disconnected: 'cuenta desconectada',
      unpaid: 'cuenta sin terminar',
      dailyCap: 'límite diario alcanzado',
      rejected: `rechazado por ${P}`,
      other: 'no se ha publicado',
    },
    panelHead: `Post de ${P}`,
    cta: 'Abrir tus posts',
    reconnectCta: `Volver a conectar ${P}`,
    unpaidCta: `Terminar de añadir ${P}`,
    helpLink: 'Por qué fallan los posts',
    human: '¿Atascado? Responde a este email. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque un post tuyo en Antwork no se pudo publicar.',
  },
}

/** `{% if reconnect %}…{% elsif … %}…{% else %}…{% endif %}`, decided per send. */
function reasonBranch(lines: ReasonCopy): string {
  return [
    `{% if ${OURS} %}{% if event.properties.auto_retry %}${lines.oursRetry}{% else %}${lines.ours}{% endif %}`,
    `{% elsif ${is('token_invalid', 'account_unhealthy')} %}${lines.reconnect}`,
    `{% elsif ${is('account_disconnected')} %}${lines.disconnected}`,
    `{% elsif ${is('account_unpaid')} %}${lines.unpaid}`,
    `{% elsif ${is('daily_cap')} %}${lines.dailyCap}`,
    `{% elsif ${is('platform_rejected')} %}${lines.rejected}`,
    `{% else %}${lines.other}{% endif %}`,
  ].join('')
}

const OURS = "event.properties.failure_kind == 'ours'"

/**
 * The button: a dead or unfinished connection gets the fix itself, with the
 * posts beside it; everything else opens the posts, with the help page beside.
 * Branched whole, because an `href` is escaped and cannot hold quoted Liquid.
 */
function actionBranch(reconnect: string, unpaid: string, other: string): string {
  return [
    `{% if ${OURS} %}${other}`,
    `{% elsif ${is('token_invalid', 'account_unhealthy')} %}${reconnect}`,
    `{% elsif ${is('account_unpaid')} %}${unpaid}`,
    `{% else %}${other}{% endif %}`,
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
  const posts = { href: postsUrl, label: c.cta }
  const help = { href: helpUrl, label: c.helpLink }
  const reconnect = [{ href: connectionsUrl, label: c.reconnectCta }, posts] as const
  const unpaid = [{ href: connectionsUrl, label: c.unpaidCta }, posts] as const
  const other = [posts, help] as const
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.subject),
      emailText(reasonBranch(c.lines)),
      noticePanel({ head: c.panelHead, tag: emailTag(reasonBranch(c.tags), 'danger') }),
      actionBranch(emailActions(...reconnect), emailActions(...unpaid), emailActions(...other)),
    ].join('\n'),
    text: [
      c.subject,
      '',
      reasonBranch(c.lines),
      '',
      actionBranch(emailActionsText(...reconnect), emailActionsText(...unpaid), emailActionsText(...other)),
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
  sender: 'antwork',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    {
      campaign: CAMPAIGN,
      unsubscribe: false,
      kind: 'system',
      hero: emailHero('publish-failed', 'A post that did not go out'),
      human: { en: COPY.en.human, es: COPY.es.human },
    }
  ),
}
