import { Timestamp } from 'firebase-admin/firestore'
import { getAdminDb } from '@/lib/firebase-admin'
import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'
import { instagramLoginProps, type MetaLoginType } from '@/lib/socials/instagram-login-type'
import { STATE_TTL_SECONDS } from '@/lib/socials/oauth-state'
import { SOCIAL_CONNECT_TTL_SECONDS } from '@/lib/mcp-connect-token'
import { platformHoldAdvice } from '@/lib/socials/platform-hold'
import {
  connectDeviceFromStored,
  metaConnectDeviceProps,
  type ConnectDevice,
} from '@/lib/socials/connect-device'

/**
 * A server-side record of every social connect attempt.
 *
 * `social_connect_started` fires as the user leaves for the provider, and the
 * only thing that ever said "they never came back" was the browser: a
 * sessionStorage note on Connections, read in the same tab, within ten
 * minutes. An MCP connect link, a closed tab, a second device or a picker the
 * user walked away from left `started` with no partner at all.
 *
 * So the connect route writes one document per attempt, the callbacks close it,
 * and `/api/cron/connect-sweep` turns whatever is still open after
 * `ABANDON_AFTER_MS` into `social_connect_abandoned` with
 * `detected_by: 'server_sweep'`, for every surface.
 *
 * Every write here is fail-soft: a connect must never fail because its
 * bookkeeping did. The documents carry `expireAt` (Firestore TTL) so nothing
 * here needs a cleanup job.
 *
 * Status moves `open` -> `picker` (LinkedIn/YouTube handed off to the account
 * picker) -> `connected` | `failed` | `abandoned`, or `superseded` when the
 * same user starts the same platform again before this one ended.
 */

export const CONNECT_ATTEMPTS_COLLECTION = 'social_connect_attempts'

export type ConnectAttemptStatus =
  | 'open'
  | 'picker'
  | 'connected'
  | 'failed'
  | 'abandoned'
  | 'superseded'

/** Statuses the sweep and the closers still consider live. */
const LIVE_STATUSES: ConnectAttemptStatus[] = ['open', 'picker']

/** How long a document outlives its attempt before Firestore TTL deletes it. */
const ATTEMPT_TTL_MS = 7 * 24 * 60 * 60 * 1000

/**
 * An attempt still live after this long is abandoned. Generous on purpose: an
 * Instagram user switching to a Professional account mid-connect can take
 * several minutes, and a false abandon is worse than a late one.
 */
export const ABANDON_AFTER_MS = 30 * 60 * 1000

/** Bounded per run; at every-15-minutes this is far above any real backlog. */
export const SWEEP_BATCH_SIZE = 200

/** A user retrying the same platform leaves a few live attempts, never many. */
const CLOSE_BATCH_SIZE = 20

export async function recordConnectAttempt(args: {
  userId: string
  workspaceId: string
  platform: string
  isReconnect: boolean
  surface: 'web' | 'mcp' | 'client_link'
  /** Instagram only: the flow it was sent through, for the sweep's `login_type`. */
  loginType?: MetaLoginType
  /**
   * Instagram and Facebook only: where it was attempted from
   * (`connect-device.ts`), kept so the failure and the sweep's abandon carry
   * it too.
   */
  device?: ConnectDevice | null
  /**
   * The attempt continues the one it supersedes (Facebook's business leg,
   * started from the callback): it takes that one's `client`, which only the
   * first leg's link carried.
   */
  continuesAttempt?: boolean
  /** The Instagram reconnect that turns creator reads on, for `nextStepForFailure`. */
  creatorReads?: boolean
}): Promise<ConnectDevice | null> {
  // What the started event reports: the given device, with an inherited
  // `client` once the superseded attempt is read.
  let device = args.device ?? null
  try {
    // A new click replaces the user's earlier live attempt on this platform:
    // one person clicking Connect six times in ten minutes was six
    // "abandoned" events, which made one stuck person read as a wall. Only the last attempt of a burst can now be abandoned.
    const superseded = await moveLiveAttempts(args.userId, args.platform, ['open'], 'superseded')
    if (device && !device.client && args.continuesAttempt) {
      const client = latestDevice(superseded)?.client ?? null
      if (client) device = { ...device, client }
    }
    const startedAt = Timestamp.now()
    await getAdminDb()
      .collection(CONNECT_ATTEMPTS_COLLECTION)
      .add({
        userId: args.userId,
        workspaceId: args.workspaceId,
        platform: args.platform,
        isReconnect: args.isReconnect,
        surface: args.surface,
        ...(args.loginType ? { loginType: args.loginType } : {}),
        ...(device ? { device } : {}),
        ...(args.creatorReads ? { creatorReads: true } : {}),
        startedAt,
        status: 'open',
        expireAt: Timestamp.fromMillis(startedAt.toMillis() + ATTEMPT_TTL_MS),
      })
  } catch (error) {
    // error-reporting: log-only — bookkeeping for the abandon sweep; the
    // connect it records must go ahead without it, and the started event has
    // already counted the attempt.
    console.error('[connect-attempts] record failed', error)
  }
  return device
}

/** Pages a close drains at most: CLOSE_BATCH_SIZE each, far past any real backlog. */
const CLOSE_MAX_PAGES = 5

async function moveLiveAttempts(
  userId: string,
  platform: string,
  from: ConnectAttemptStatus[],
  to: ConnectAttemptStatus,
  extra: Record<string, unknown> = {}
): Promise<FirebaseFirestore.DocumentData[]> {
  const db = getAdminDb()
  const moved: FirebaseFirestore.DocumentData[] = []
  // Every live duplicate, not one page: a success that left any open was a
  // "didn't finish" email to someone who had (audit 2026-11-18).
  for (let page = 0; page < CLOSE_MAX_PAGES; page++) {
    const snap = await db
      .collection(CONNECT_ATTEMPTS_COLLECTION)
      .where('userId', '==', userId)
      .where('platform', '==', platform)
      .where('status', 'in', from)
      .limit(CLOSE_BATCH_SIZE)
      .get()
    if (snap.empty) break
    const batch = db.batch()
    const now = Timestamp.now()
    for (const doc of snap.docs) {
      batch.update(doc.ref, to === 'picker' ? { status: to, pickerAt: now } : { status: to, resolvedAt: now, ...extra })
    }
    await batch.commit()
    for (const doc of snap.docs) moved.push(doc.data())
    if (snap.size < CLOSE_BATCH_SIZE) break
  }
  return moved
}

/** The device of the most recently started of these attempts that has one. */
function latestDevice(attempts: FirebaseFirestore.DocumentData[]): ConnectDevice | null {
  let best: { ms: number; device: ConnectDevice } | null = null
  for (const data of attempts) {
    const device = connectDeviceFromStored(data.device)
    if (!device) continue
    const ms = toMillis(data.startedAt) ?? 0
    if (!best || ms >= best.ms) best = { ms, device }
  }
  return best?.device ?? null
}

/**
 * The attempt ended, one way or the other. Closes every live attempt for the
 * pair, because a user who clicked Connect twice made two documents and one
 * callback.
 *
 * Returns the device the latest of them was started from (null when none
 * recorded one), so `social_connect_failed` carries what `started` did.
 */
export async function closeConnectAttempts(args: {
  userId: string
  platform: string
  status: 'connected' | 'failed'
  /** A failure's `social_connect_failed` reason, kept for `recentConnectAttempts`. */
  reason?: string
  /** A connect that only granted accounts already connected here (`same_channel_again`). */
  connectedNote?: ConnectedNote
}): Promise<ConnectDevice | null> {
  try {
    const closed = await moveLiveAttempts(
      args.userId,
      args.platform,
      LIVE_STATUSES,
      args.status,
      args.status === 'failed' && args.reason
        ? { failureReason: args.reason.slice(0, 80) }
        : args.status === 'connected' && args.connectedNote
          ? { connectedNote: args.connectedNote }
          : {}
    )
    return latestDevice(closed)
  } catch (error) {
    // error-reporting: log-only — bookkeeping; the worst case is one spurious
    // abandon from the sweep, and the callback this runs in must not fail.
    console.error('[connect-attempts] close failed', error)
    return null
  }
}

/**
 * The provider called back and the user is now choosing accounts in our
 * picker. Still live — walking away from the picker is an abandon too — but
 * at a different stage, which the sweep reports.
 */
export async function markConnectAttemptsAtPicker(args: {
  userId: string
  platform: string
}): Promise<void> {
  try {
    await moveLiveAttempts(args.userId, args.platform, ['open'], 'picker')
  } catch (error) {
    // error-reporting: log-only — bookkeeping; a missed mark only reports the
    // abandon at the wrong stage, and the callback must still redirect.
    console.error('[connect-attempts] picker mark failed', error)
  }
}

function toMillis(value: unknown): number | null {
  if (value && typeof (value as Timestamp).toMillis === 'function') {
    return (value as Timestamp).toMillis()
  }
  return null
}

/**
 * Whether an account on the attempt's platform was connected (or reconnected,
 * which rewrites `connectedAt`) in its workspace at or after `startedMs`.
 * `connectedAt` rather than `updatedAt`, which token refreshes also move.
 */
async function connectedSince(data: FirebaseFirestore.DocumentData, startedMs: number): Promise<boolean> {
  if (typeof data.workspaceId !== 'string' || !data.workspaceId || typeof data.platform !== 'string') return false
  const accounts = await getAdminDb()
    .collection('social_accounts')
    .where('workspaceId', '==', data.workspaceId)
    .where('platform', '==', data.platform)
    .get()
  return accounts.docs.some((a) => {
    const ms = toMillis(a.data().connectedAt)
    return ms !== null && ms >= startedMs
  })
}

/**
 * What the server knows about an abandon, as `social_connect_abandoned`'s
 * `reason`.
 *
 * - `provider_never_returned`: the provider never called our callback. Every
 *   callback outcome (a code, a Cancel, an error, a bad or expired state)
 *   closes the attempt, so an attempt still `open` means the user stopped on
 *   the provider's own page. On TikTok such a connect has no callback
 *   request at all in the logs, so no state or token check is reached
 *   (#3547).
 * - `picker_not_finished`: the provider called back and the user left our
 *   account picker without choosing.
 */
type AbandonReason = 'provider_never_returned' | 'picker_not_finished'

function abandonReason(atPicker: boolean): AbandonReason {
  return atPicker ? 'picker_not_finished' : 'provider_never_returned'
}

/**
 * Emit `social_connect_abandoned` for every attempt live past
 * `ABANDON_AFTER_MS`, then close it as `abandoned`. Throws on a Firestore
 * failure; the cron route reports it.
 */
export async function sweepAbandonedConnectAttempts(
  nowMs: number = Date.now()
): Promise<{ attemptsSwept: number; batchFull: boolean }> {
  const db = getAdminDb()
  const cutoff = Timestamp.fromMillis(nowMs - ABANDON_AFTER_MS)
  const snap = await db
    .collection(CONNECT_ATTEMPTS_COLLECTION)
    .where('status', 'in', LIVE_STATUSES)
    .where('startedAt', '<', cutoff)
    .orderBy('startedAt', 'asc')
    .limit(SWEEP_BATCH_SIZE)
    .get()

  const resolvedAt = Timestamp.fromMillis(nowMs)
  // Sequential: `captureServer` flushes per call, and a run is at most a
  // couple of hundred small writes.
  for (const doc of snap.docs) {
    const data = doc.data()
    const startedMs = toMillis(data.startedAt)
    // The user got there anyway: a second tab, another device, an attempt the
    // callback's close missed. "Didn't finish" emails went to people who had
    // (audit 2026-11-18), so this one closes as connected, silently.
    if (startedMs !== null && (await connectedSince(data, startedMs))) {
      await doc.ref.update({ status: 'connected', resolvedAt, closedBy: 'server_sweep' })
      continue
    }
    const atPicker = data.status === 'picker'
    await captureServer(data.userId, EVENTS.SOCIAL_CONNECT_ABANDONED, {
      platform: data.platform,
      workspace_id: data.workspaceId ?? null,
      connect_surface: data.surface ?? null,
      is_reconnect: data.isReconnect === true,
      stage: atPicker ? 'picker' : 'provider',
      reason: abandonReason(atPicker),
      detected_by: 'server_sweep',
      ...instagramLoginProps(data.platform, data.loginType),
      ...metaConnectDeviceProps(data.platform, connectDeviceFromStored(data.device)),
      ...(startedMs !== null ? { minutes_open: Math.round((nowMs - startedMs) / 60000) } : {}),
    })
    await doc.ref.update({ status: 'abandoned', resolvedAt })
  }

  return { attemptsSwept: snap.size, batchFull: snap.size >= SWEEP_BATCH_SIZE }
}

// ---------------------------------------------------------------------------
// The outcome, for the AI that handed out the link.
// ---------------------------------------------------------------------------

/** How far back `recentConnectAttempts` looks. */
const RECENT_WINDOW_MS = 24 * 60 * 60 * 1000

/** One bounded read: a workspace makes a handful of attempts a day, never this many. */
const RECENT_LIMIT = 30

/**
 * `same_channel_again`: a YouTube connect whose picked channel was already
 * connected in this workspace. Google signs in to one identity at a time, and
 * a second channel lives on its Brand Account: someone "connects" their second
 * channel and gets the first one again, and one person posted several Shorts to the wrong channel before noticing.
 *
 * `pinterest_app_access`: the account connected, but Pinterest refuses
 * Antwork's app access to it (403 at the connect's boards lookup, #3434), so
 * publishing to it fails. The account carries the same as a `platformHold`.
 *
 * `same_account_again`: a TikTok connect (not a reconnect) that came back as an
 * account already connected here. TikTok connects whichever account is logged
 * in to it in the browser, so adding a second account gives the first again.
 *
 * `facebook_no_new_page`: a Facebook connect (not a reconnect) whose Pages
 * were all connected here already (`facebook-callback-pages.ts`).
 *
 * `facebook_pages_lost`: the grant cut off Pages connected before, which now
 * need a reconnect (`facebook-lost-pages.ts`).
 */
export type ConnectedNote =
  | 'same_channel_again'
  | 'pinterest_app_access'
  | 'same_account_again'
  | 'facebook_no_new_page'
  | 'facebook_pages_lost'

export interface ConnectAttemptSummary {
  platform: string
  outcome: 'started' | 'abandoned' | 'failed' | 'connected'
  /** A failure's `social_connect_failed` reason, or on `connected` a `ConnectedNote`. */
  reason?: string
  /** When it ended, or when it started while still open. */
  at: string | null
  /** What gets the user past it; absent on `connected`. */
  nextStep?: string
}

const minutes = (seconds: number) => Math.round(seconds / 60)

const NO_PAGES =
  'Facebook found no Page to connect. In Meta\'s dialog the user picks the Business portfolio that owns the Page and ticks the Page itself; with no Page yet, they create one at facebook.com/pages/create first. Then a fresh link from get_connection_urls.'

const FAILURE_NEXT_STEP: Record<string, string> = {
  no_facebook_pages: NO_PAGES,
  no_facebook_pages_retry_business: NO_PAGES,
  no_channel_found:
    'That Google account has no YouTube channel. The user picks the brand account that owns the channel in Google\'s account chooser, or creates a channel at youtube.com first. Then a fresh link from get_connection_urls. A channel only shared with them in YouTube Studio (as Manager or Editor) never appears: Google gives invited people no YouTube API access, so the user forwards that fresh link to the channel\'s owner, who opens it and signs in.',
  user_denied:
    'The user declined on the platform\'s consent screen. A fresh link from get_connection_urls, allowing every permission asked: Antwork cannot post without them.',
  state_expired: `The connect expired: a link lasts ${minutes(SOCIAL_CONNECT_TTL_SECONDS)} minutes and the platform sign-in ${minutes(STATE_TTL_SECONDS)}. A fresh link from get_connection_urls, opened right away.`,
}

/**
 * A Facebook "decline" need not be a no (#3055): Meta's dialog ends as
 * `access_denied` when the user presses Edit settings and gets lost in the
 * Business portfolio and Page steps, or unticks a permission. So the step
 * says what to pick, like the web panel (`FacebookPageRecovery`, `declined`).
 */
const FACEBOOK_DECLINED =
  'Facebook reported the dialog as declined, which usually means a step in it was missed rather than a no. A fresh link from get_connection_urls; in Meta\'s window, if it offers to continue with previous settings, the user presses Edit settings (or Edit previous settings), not Continue, picks the Business portfolio that owns their Page, ticks the Page, and leaves every permission on: Antwork cannot post without them. With no Page yet, they create one at facebook.com/pages/create first.'

/**
 * An Instagram decline can happen in Facebook's dialog (Unified Login, the
 * default for new connects), with the same missed steps (#3067). The way
 * round them is Instagram's own login, which needs no Page or portfolio;
 * like the web panel (`InstagramDeclineRecovery`), the step offers both.
 */
const INSTAGRAM_DECLINED =
  'Instagram reported the sign-in as declined, which usually means a step in Facebook\'s window was missed rather than a no. Two ways on: in Antwork\'s Connections page, "Connect with Instagram\'s own login" (it needs a Professional account, but no Facebook Page or Business portfolio); or a fresh link from get_connection_urls, where in Facebook\'s window, if it offers to continue with previous settings, the user presses Edit settings (or Edit previous settings), not Continue, picks the Business portfolio, ticks the Page linked to their Instagram and the Instagram account itself, and leaves every permission on: Antwork cannot post without them.'

/**
 * The same decline on "Reconnect with Facebook login", the move that lets an
 * account read other creators. Instagram's own login cannot do that, so it is
 * not a way on here (#496). Unified Login needs the Business portfolio that
 * owns the Instagram account and no Facebook Page:
 * https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login
 */
const INSTAGRAM_CREATOR_READS_DECLINED =
  'Facebook reported the dialog as declined, which usually means a step in it was missed rather than a no. The Instagram account is still connected as it was; reading other creators stays off, because only the Facebook login allows it and Instagram\'s own login does not. The way on is the same reconnect: "Reconnect with Facebook login" in the account\'s menu on Antwork\'s Connections page. In Facebook\'s window, if it offers to continue with previous settings, the user presses Edit settings (or Edit previous settings), not Continue, picks the Business portfolio that owns their Instagram account (no Facebook Page is needed), ticks the Instagram account itself, and leaves every permission on: Antwork cannot post without them.'

const nextStepForFailure = (platform: string, reason: string | undefined, creatorReads: boolean): string =>
  (reason === 'user_denied' && platform === 'facebook' && FACEBOOK_DECLINED) ||
  (reason === 'user_denied' && platform === 'instagram' && creatorReads && INSTAGRAM_CREATOR_READS_DECLINED) ||
  (reason === 'user_denied' && platform === 'instagram' && INSTAGRAM_DECLINED) ||
  (reason && FAILURE_NEXT_STEP[reason]) ||
  GENERIC_FAILURE

const SAME_CHANNEL_AGAIN =
  'Google granted a channel this workspace already had, so nothing new was connected. To add the other channel, a fresh link from get_connection_urls; in Google\'s account chooser the user picks that channel\'s Brand Account (listed under their email), not their own name. Tell them which channel is connected (list_social_accounts `channelUrl`) before anything is posted.'

const SAME_ACCOUNT_AGAIN =
  'TikTok signed in as an account this workspace already had, so nothing new was connected. TikTok connects whichever account is logged in to tiktok.com in that browser: the user switches to the other account there (or logs out) first, then opens a fresh link from get_connection_urls. Tell them which TikTok account is connected (list_social_accounts) before anything is posted.'

/** The account's own `platformHold` advice, on the connect that met it. */
const PINTEREST_APP_ACCESS = `Connected, with a catch. ${platformHoldAdvice({ kind: 'pinterest_app_access', since: new Date(0) })}`

const FACEBOOK_NO_NEW_PAGE_STEP =
  'Facebook shared only Pages this workspace already had, so nothing new was connected. Either the Page was not ticked in Facebook\'s list of Pages, or the user\'s Facebook profile cannot grant it (it does not have full control of the Page, or the Page sits in a Business portfolio they do not manage). For the first, a fresh link from get_connection_urls; when Facebook offers to continue with previous settings, the user presses Edit settings (or Edit previous settings), not Continue, which keeps the earlier Pages, then chooses Opt in to current Pages only and ticks every Page, including ones already connected; for the second, a full admin of the Page gives them full control in the Page\'s settings first. Connections in the web app shows the same steps.'

const FACEBOOK_PAGES_LOST_STEP =
  'Facebook connected, but one or more Pages connected before lost access: a Page left unticked in Facebook\'s list stops posting from Antwork. They are the Facebook accounts list_social_accounts reports as needing reconnection, and posts to them fail until access is restored. The way back is a fresh link from get_connection_urls; when Facebook offers to continue with previous settings, the user presses Edit settings (or Edit previous settings), not Continue, then chooses Opt in to current Pages only and ticks every Page they want in Antwork in one go, the lost ones and the ones that still work.'

/** The next step for a connect that worked but did not add what the user came for. */
const CONNECTED_NOTE_NEXT_STEP: Record<ConnectedNote, string> = {
  same_channel_again: SAME_CHANNEL_AGAIN,
  same_account_again: SAME_ACCOUNT_AGAIN,
  pinterest_app_access: PINTEREST_APP_ACCESS,
  facebook_no_new_page: FACEBOOK_NO_NEW_PAGE_STEP,
  facebook_pages_lost: FACEBOOK_PAGES_LOST_STEP,
}

const GENERIC_FAILURE =
  'The connect failed. A fresh link from get_connection_urls; its `requirements` say what the account needs.'

const OUTCOME_NEXT_STEP = {
  started:
    'The user has not finished the platform\'s sign-in. Nothing appears until they do; ask them to say when they are done.',
  abandoned:
    'The user left the platform\'s sign-in without finishing. Ask what they saw; a fresh link from get_connection_urls if they retry.',
} as const

/**
 * A TikTok abandon is a stop on TikTok's own page: it never sent the user back
 * (#3547), so nothing of ours refused it. The usual wall there is TikTok's web
 * log-in, which is separate from the phone app: on a computer, someone may
 * never have logged in to tiktok.com. Same advice as the web toast
 * (`socials.toasts.errors.connectAbandonedTiktok`).
 */
const TIKTOK_ABANDONED =
  'TikTok never sent the user back to Antwork: they stopped on TikTok\'s own page, usually its log-in (on tiktok.com, separate from the phone app). Ask what TikTok showed. Then a fresh link from get_connection_urls, opened in a browser already logged in to tiktok.com (on a computer, TikTok\'s QR code log-in works with the TikTok app on their phone), or opened on the phone that has the TikTok app.'

const nextStepForAbandon = (platform: string): string =>
  platform === 'tiktok' ? TIKTOK_ABANDONED : OUTCOME_NEXT_STEP.abandoned

function isoOf(value: unknown): string | null {
  const ms = toMillis(value)
  return ms === null ? null : new Date(ms).toISOString()
}

/**
 * The latest connect attempt per platform in this workspace over the last day:
 * how it ended and what to do next. MCP `list_social_accounts` /
 * `get_connection_urls` and the REST connect-urls carry it, so an AI that
 * handed out a link reads the outcome instead of polling the account list.
 *
 * One bounded query on (workspaceId, startedAt). Never throws: it is advice,
 * and the answer it rides on stands without it.
 */
export async function recentConnectAttempts(
  workspaceId: string,
  nowMs: number = Date.now()
): Promise<ConnectAttemptSummary[]> {
  try {
    const snap = await getAdminDb()
      .collection(CONNECT_ATTEMPTS_COLLECTION)
      .where('workspaceId', '==', workspaceId)
      .where('startedAt', '>=', Timestamp.fromMillis(nowMs - RECENT_WINDOW_MS))
      .orderBy('startedAt', 'desc')
      .limit(RECENT_LIMIT)
      .get()
    const latest = new Map<string, ConnectAttemptSummary>()
    for (const doc of snap.docs) {
      const data = doc.data() as Record<string, unknown>
      const platform = typeof data.platform === 'string' ? data.platform : ''
      // Superseded: a newer attempt on the platform replaced it.
      if (!platform || latest.has(platform) || data.status === 'superseded') continue
      const status = data.status as ConnectAttemptStatus
      const note = typeof data.connectedNote === 'string' ? data.connectedNote : ''
      if (status === 'connected' && Object.prototype.hasOwnProperty.call(CONNECTED_NOTE_NEXT_STEP, note)) {
        latest.set(platform, {
          platform,
          outcome: 'connected',
          reason: note,
          at: isoOf(data.resolvedAt),
          nextStep: CONNECTED_NOTE_NEXT_STEP[note as ConnectedNote],
        })
      } else if (status === 'connected') {
        latest.set(platform, { platform, outcome: 'connected', at: isoOf(data.resolvedAt) })
      } else if (status === 'failed') {
        const reason = typeof data.failureReason === 'string' ? data.failureReason : undefined
        latest.set(platform, {
          platform,
          outcome: 'failed',
          ...(reason ? { reason } : {}),
          at: isoOf(data.resolvedAt),
          nextStep: nextStepForFailure(platform, reason, data.creatorReads === true),
        })
      } else if (status === 'abandoned') {
        latest.set(platform, { platform, outcome: 'abandoned', at: isoOf(data.resolvedAt), nextStep: nextStepForAbandon(platform) })
      } else {
        latest.set(platform, { platform, outcome: 'started', at: isoOf(data.startedAt), nextStep: OUTCOME_NEXT_STEP.started })
      }
    }
    return [...latest.values()]
  } catch (error) {
    // error-reporting: log-only — advice riding on an account list; the list
    // stands without it, and an index still building ends on its own.
    console.warn('[connect-attempts] recent read failed:', error instanceof Error ? error.message : error)
    return []
  }
}
