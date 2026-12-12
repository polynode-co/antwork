import { emailEyebrow, emailHeading, emailHero, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { emailActions, emailActionsText, emailTag, noticePanel } from './notice-blocks'
import { LIQUID_PLATFORM_NAME, bilingualEmail, homeLink, withUtm, type LocalizedEmail } from './shell'
import type { LifecycleEmail, LifecycleGraph } from './types'
import { PLATFORM_BRAND, PLATFORM_ORDER } from '@/components/socials/platform-brand'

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
 *
 * Read before everything, `retry_after` (`ourSideRetryAfter`): the post is not
 * failed but waiting for a reset at a known time, today only a YouTube upload
 * refused by our project's daily allowance (#3065), retried after midnight
 * Pacific for up to three days (`YOUTUBE_QUOTA_RETRY_WINDOW_MS`). Read as a
 * failure, this email would say the video "did not go out" hours before it
 * published on its own (#3425), so that case gets its own subject,
 * line and tag, and says there is nothing to do. A LinkedIn post held after
 * the member's daily share limit and sent again once a day later (#3628)
 * waits too, with its own words (`share_limit_hold`); if
 * that send is refused as well, the email that follows is the ordinary
 * `platform_rejected` one, without `retry_after`.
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

/** A post waiting for a reset (`retry_after`): not a failure, nothing to do. */
interface WaitingCopy {
  subject: string
  preheader: string
  line: string
  tag: string
}

interface FailedCopy {
  eyebrow: string
  subject: string
  preheader: string
  waiting: WaitingCopy
  /** A LinkedIn post held after the member's daily share limit (`share_limit_hold`, #3628). */
  shareLimit: WaitingCopy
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
    waiting: {
      subject: `Your ${P} video is waiting to go out`,
      preheader: 'Nothing to do: it goes out on its own after the daily reset.',
      line: `${P} limits how many videos Antwork can upload each day, and today's uploads are used up. Your video is waiting in line, and Antwork uploads it on its own once the limit resets, just after midnight Pacific time. There is nothing for you to do: publishing it again before then is refused for the same reason. If it still cannot go out within three days, it stays in your posts to reschedule.`,
      tag: 'waiting for the daily reset',
    },
    shareLimit: {
      subject: `Your ${P} post goes out again tomorrow`,
      preheader: 'Nothing to do: Antwork sends it again once, a day later.',
      line: `${P} limits how many posts a member without a verified profile can share in a day, and this account reached it. Your connection is fine. Antwork holds the post and sends it again on its own, once, 24 hours after ${P} refused it. There is nothing for you to do, and you can still reschedule, edit or delete it before then. If ${P} refuses it again, it stays in your posts to reschedule.`,
      tag: 'held for the daily limit',
    },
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
    waiting: {
      subject: `Tu vídeo de ${P} está en espera para publicarse`,
      preheader: 'No tienes que hacer nada: sale solo tras el reinicio diario.',
      line: `${P} limita cuántos vídeos puede subir Antwork cada día, y los de hoy ya se han agotado. Tu vídeo está en cola, y Antwork lo sube por sí solo en cuanto se reinicia el límite, poco después de la medianoche en la hora del Pacífico. No tienes que hacer nada: si lo publicas de nuevo antes, se rechaza por el mismo motivo. Si en tres días todavía no ha podido salir, se queda en tus posts para reprogramarlo.`,
      tag: 'en espera del reinicio diario',
    },
    shareLimit: {
      subject: `Tu post de ${P} se vuelve a enviar mañana`,
      preheader: 'No tienes que hacer nada: Antwork lo reenvía una vez, un día después.',
      line: `${P} limita cuántos posts puede compartir al día un miembro sin perfil verificado, y esta cuenta lo alcanzó. Tu conexión funciona. Antwork guarda el post y lo vuelve a enviar por sí solo, una vez, 24 horas después de que ${P} lo rechazara. No tienes que hacer nada, y hasta entonces puedes reprogramarlo, editarlo o eliminarlo. Si ${P} lo rechaza otra vez, se queda en tus posts para reprogramarlo.`,
      tag: 'en espera por el límite diario',
    },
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
const WAITING = 'event.properties.retry_after'

const SHARE_LIMIT = 'event.properties.share_limit_hold'

/**
 * `{% if waiting %}…{% else %}…{% endif %}`: a post waiting for a reset reads
 * as waiting, not failed. A LinkedIn post held after its share limit gets its
 * own words (`shareLimit`), any other wait the YouTube ones.
 */
function waitingBranch(waiting: string, otherwise: string, shareLimit: string = waiting): string {
  return `{% if ${WAITING} %}{% if ${SHARE_LIMIT} %}${shareLimit}{% else %}${waiting}{% endif %}{% else %}${otherwise}{% endif %}`
}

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
  // `/docs/troubleshooting/post-failed`, at the platform's section: its
  // reasons and what to change. The anchor is the event's platform (`x`,
  // `instagram`, ...); a platform with no section of its own opens the page's top.
  const helpUrl = withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/docs/troubleshooting/post-failed#{{ event.properties.platform }}`, {
    campaign: CAMPAIGN,
    content: 'help',
  })
  const posts = { href: postsUrl, label: c.cta }
  const help = { href: helpUrl, label: c.helpLink }
  const reconnect = [{ href: connectionsUrl, label: c.reconnectCta }, posts] as const
  const unpaid = [{ href: connectionsUrl, label: c.unpaidCta }, posts] as const
  const other = [posts, help] as const
  const subject = waitingBranch(c.waiting.subject, c.subject, c.shareLimit.subject)
  const line = waitingBranch(c.waiting.line, reasonBranch(c.lines), c.shareLimit.line)
  return {
    subject,
    preheader: waitingBranch(c.waiting.preheader, c.preheader, c.shareLimit.preheader),
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(subject),
      emailText(line),
      noticePanel({
        head: c.panelHead,
        tag: waitingBranch(emailTag(c.waiting.tag, 'neutral'), emailTag(reasonBranch(c.tags), 'danger'), emailTag(c.shareLimit.tag, 'neutral')),
      }),
      actionBranch(emailActions(...reconnect), emailActions(...unpaid), emailActions(...other)),
    ].join('\n'),
    text: [
      subject,
      '',
      line,
      '',
      actionBranch(emailActionsText(...reconnect), emailActionsText(...unpaid), emailActionsText(...other)),
    ].join('\n'),
  }
}

/** How long a failure waits for the person to fix it before the email goes. */
export const RECOVERY_WAIT = '45m'

const publishedOn = (platform?: string) => ({
  filters: {
    events: [
      {
        id: 'post_published',
        name: 'post_published',
        type: 'events',
        ...(platform ? { properties: [{ key: 'platform', type: 'event', value: [platform], operator: 'exact' }] } : {}),
      },
    ],
    source: 'events',
  },
})

/**
 * Between the failure and the email: a wait for a publish that shows the
 * person already fixed it (reconnected, retried). Only a publish on the
 * **same network** cancels the email: someone whose LinkedIn keeps failing
 * still hears about it while their X posts go out.
 *
 * A wait step's filter cannot compare against the trigger event's
 * `platform`, so the branch reads it first and each network gets its own wait
 * filtered on that network. A failure without a known network (none today)
 * takes `wait_for_recovery`, which any publish ends, as every failure did
 * before. The trigger, its per person and network mask and the email step
 * stay as they are in PostHog.
 */
export const PUBLISH_FAILED_GRAPH: LifecycleGraph = {
  steps: [
    {
      id: 'branch_platform',
      type: 'conditional_branch',
      name: 'Which network failed',
      description: 'One branch per network, so only a publish on the network that failed cancels the email.',
      config: {
        conditions: PLATFORM_ORDER.map((platform) => ({
          filters: { source: 'events', properties: [{ key: 'platform', type: 'event', value: [platform], operator: 'exact' }] },
        })),
      },
    },
    ...PLATFORM_ORDER.map((platform) => ({
      id: `wait_${platform}`,
      type: 'wait_until_condition' as const,
      name: `Wait 45 minutes for a publish on ${PLATFORM_BRAND[platform].name}`,
      description: `A failure on ${PLATFORM_BRAND[platform].name} that the person fixes right away needs no email; a publish on another network does not cancel it.`,
      config: {
        events: [{ name: `Published on ${PLATFORM_BRAND[platform].name}`, ...publishedOn(platform) }],
        condition: { filters: null },
        max_wait_duration: RECOVERY_WAIT,
      },
    })),
    {
      id: 'wait_for_recovery',
      type: 'wait_until_condition',
      name: 'Wait 45 minutes for a publish',
      description: 'A failure on a network the branch does not list: any publish ends the wait.',
      config: {
        events: [{ name: 'Published a post', ...publishedOn() }],
        condition: { filters: null },
        max_wait_duration: RECOVERY_WAIT,
      },
    },
    {
      id: 'exit',
      type: 'exit',
      name: 'Exit',
      description: '',
      config: { reason: 'Published again on that network, or emailed' },
    },
  ],
  edges: [
    { from: 'trigger', to: 'branch_platform', type: 'continue' },
    ...PLATFORM_ORDER.map((platform, index) => ({
      from: 'branch_platform',
      to: `wait_${platform}`,
      type: 'branch' as const,
      index,
    })),
    { from: 'branch_platform', to: 'wait_for_recovery', type: 'continue' },
    // A wait step's branch 0 is "the event came": the person published, so no email.
    ...[...PLATFORM_ORDER.map((p) => `wait_${p}`), 'wait_for_recovery'].flatMap((wait) => [
      { from: wait, to: 'exit', type: 'branch' as const, index: 0 },
      { from: wait, to: 'email_user', type: 'continue' as const },
    ]),
    { from: 'email_user', to: 'exit', type: 'continue' },
  ],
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
 * platform for 24h, so one dead token failing 20 posts sends one email. It
 * waits 45 minutes first, and a publish on the same network in that time
 * sends nothing ({@link PUBLISH_FAILED_GRAPH}, written by the sync). No
 * unsubscribe link, like the expiry notice: it is about a post they asked to
 * go out. Settings → Notifications turns it off (`notify_publish_failed`).
 */
export const firstPublishFailed: LifecycleEmail = {
  key: 'first-publish-failed',
  name: 'Service — first publish failed',
  // Workflow "Publish failed"; the prd deploy's sync writes the copy.
  target: { kind: 'hog_flow_action', id: '01a1349f-e323-0000-3445-60e16d23e769', actionId: 'email_user' },
  graph: PUBLISH_FAILED_GRAPH,
  sender: 'antwork',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    {
      campaign: CAMPAIGN,
      unsubscribe: false,
      kind: 'system',
      // One alt for every branch, so it names no outcome: a waiting post has not failed.
      hero: emailHero('publish-failed', 'An update on your post'),
      human: { en: COPY.en.human, es: COPY.es.human },
    }
  ),
}
