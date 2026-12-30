import { NextResponse } from 'next/server'
import { billingPersonProperties } from '@/lib/billing/person-billing'
import { getAdminDb } from '@/lib/firebase-admin'
import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'
import { reportServerError } from '@/lib/server-error-reporting'
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits'
import { isPayingForAccounts } from '@/lib/billing/account-allowance'
import { getAccountAllowance } from '@/lib/billing/account-allowance-server'
import { countBillableAccounts } from '@/lib/quota-helpers'
import { isMediaRequired } from '@/lib/platforms/common/media-specs'
import { closeConnectAttempts, recordConnectAttempt, type ConnectedNote } from '@/lib/socials/connect-attempts'
import { metaConnectDeviceProps, type ConnectDevice } from '@/lib/socials/connect-device'
import {
  instagramLoginProps,
  type MetaLoginType,
  type InstagramLoginVariantSource,
} from '@/lib/socials/instagram-login-type'

/**
 * Activation step 2, emitted where the truth is.
 *
 * This used to fire from the browser, on whichever page the OAuth callback
 * happened to redirect to. The eight callbacks redirect to three different
 * destinations, and only one of them captured, so:
 *
 *   - x, threads, tiktok, instagram, pinterest, facebook emitted nothing
 *   - linkedin and youtube emitted only via the multi-account select page;
 *     their single-account onboarding auto-connect was dark
 *   - the `/home` emitter was unreachable — no callback redirects there with
 *     `?success=<platform>_connected`
 *   - every reconnect was dark, on every platform
 *
 * The account write is server-side and unambiguous, so the event belongs next
 * to it. Same reasoning that moved `post_published` into the publish worker: a
 * browser that happens to be on the right page is not a reliable observer of a
 * server-side write.
 */

type SocialConnectContext = {
  userId: string
  workspaceId: string
  platform: string
  /**
   * Whether the user arrived here to repair a connection rather than make one.
   *
   * Derived from `stateData.reauthAccountId`, which the reconnect button sets
   * and which is present identically in all eight callbacks. The alternative —
   * inferring update-vs-create from each callback's own bookkeeping — is
   * expressed differently in every file (`existingQuery.empty`, `updateDocId`,
   * a per-page loop in facebook), and a wrong `is_reconnect` is worse than an
   * absent one because it makes token expiry look like growth.
   *
   * It does mean re-running a plain connect on an already-connected account
   * reads as a fresh connect. That is accepted: the intent signal is the one
   * the funnel actually needs.
   */
  isReconnect: boolean
  /** `oauth_callback` for direct connects, `account_select` for the picker. */
  via: 'oauth_callback' | 'account_select'
  /** Only set by the picker, where the user connects several at once. */
  accountCount?: number
  /** Instagram and Facebook only: which Meta flow completed it (`login_type`). */
  loginType?: MetaLoginType
  /** The connect granted only accounts already connected here (YouTube: `same_channel_again`, TikTok: `same_account_again`). */
  connectedNote?: ConnectedNote
}

/**
 * How many of these accounts are on a platform that publishes text alone, i.e.
 * not one that needs media (`isMediaRequired`: Instagram, TikTok, YouTube,
 * Pinterest). The person's `text_account_count`: the Autopilot day-3 email
 * keyed on `last_connected_platform` and so skipped anyone whose latest
 * connect was Instagram, even with LinkedIn connected too (found 2026-11-18).
 */
export function textAccountCount(platforms: unknown[]): number {
  return platforms.filter((p) => typeof p === 'string' && !isMediaRequired(p)).length
}

/**
 * Count active accounts in the workspace so the person carries a live
 * `social_count` and `text_account_count`. Best-effort: a failed count must
 * not cost us the event.
 */
async function countActiveAccounts(workspaceId: string): Promise<{ total: number; text: number } | null> {
  try {
    const snap = await getAdminDb()
      .collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('isActive', '==', true)
      .select('platform')
      .get()
    return { total: snap.size, text: textAccountCount(snap.docs.map((d) => d.get('platform'))) }
  } catch {
    // error-reporting: log-only — this counts existing connections to enrich an
    // analytics event. Null omits one property; it must never break the OAuth
    // callback it runs inside.
    return null
  }
}

/**
 * The user's billable account count, for the person's tier.
 *
 * Per USER, not per workspace — `social_count` above is workspace-scoped and
 * answers a different question. Best-effort in the same way: a failed count
 * costs one property, never the event.
 *
 * Needed here because every billing emitter fires on a billing MOVEMENT, and
 * a user may never make one. Without a write on the ordinary connect path, a
 * free-tier user's tier would stay whatever signup guessed.
 */
async function countBillableForPerson(userId: string): Promise<number | null> {
  try {
    return await countBillableAccounts(userId)
  } catch {
    // error-reporting: log-only — enriches an analytics event with a count of
    // existing connections. Null omits one property; it must never break the
    // OAuth callback it runs inside.
    return null
  }
}

/**
 * Activation step 2, the intent half.
 *
 * Fires in the connect route immediately before the redirect to the provider,
 * so it records "the user asked to connect X" independently of whether the
 * provider, the user, or our callback ever completes it. Paired with
 * `social_account_connected`, the gap between the two is the consent-screen
 * drop-off — the thing `social_account_connected` alone cannot show, because an
 * absent event looks identical whether nobody clicked or everybody bounced.
 *
 * Deliberately emitted after the workspaceId/userId guard and after the
 * account-limit pre-check (`connect-limit-precheck.ts`), so it counts only
 * attempts that actually reached the provider. An attempt rejected by our own
 * 400 or refused at the limit never saw a consent screen and would pollute the
 * denominator it exists to provide; the refusal is a `social_connect_failed`
 * with `refused_before_oauth: true` instead.
 */
export async function captureSocialConnectStarted(args: {
  userId: string
  workspaceId: string
  platform: string
  /** Repairing an existing connection rather than making a new one. */
  isReconnect: boolean
  /**
   * Where the user initiated from. `mcp` means they followed a connect link
   * minted for an AI client (an mcpToken was present and verified) rather than
   * clicking in the web app.
   *
   * Not `via`, on purpose: `social_account_connected` already carries a `via`
   * on a different axis (which callback path completed it), and reusing the
   * name for a different question makes breakdowns of the pair silently
   * meaningless.
   *
   * Emitted as `connect_surface`, following `signup_surface`. It went out as
   * `surface` until 2026-08-31, which `captureServer` overwrites with `app` —
   * so every event this ever sent carried the wrong value and nothing said so.
   * `client_link` is a client connecting their own account from their
   * client link (Agency), with no Antwork login.
   */
  surface: 'web' | 'mcp' | 'client_link'
  /**
   * The user asked for a different account than the one they are logged into,
   * so the provider was told to show its login screen. Lets the funnel tell a
   * switch that completes from one that dies on the password prompt.
   */
  switchAccount?: boolean
  /**
   * The recovery path this attempt was launched from, when it was one — e.g.
   * `facebook_page_guide`, the panel Connections shows after Facebook returned
   * no Pages. Lets the funnel tell a recovered retry from a fresh attempt.
   */
  recovery?: string
  /** Facebook only: the attempt asked Meta for `business_management`. */
  businessAccess?: boolean
  /**
   * Facebook only: one id per connect, shared by the plain leg and the
   * business leg the callback continues into when the plain one found no
   * Pages, so a funnel can join the two.
   */
  flowId?: string
  /**
   * Instagram and Facebook only: the flow this attempt was sent through
   * (`login_type`), and why (`login_variant_source`), for the Unified Login
   * splits (`instagram-login-variant.ts`, `facebook-login-variant.ts`).
   */
  loginType?: MetaLoginType
  loginVariantSource?: InstagramLoginVariantSource
  /**
   * Instagram and Facebook only: device, OS, in-app browser and AI client of
   * the connect request (`connectDeviceFromRequest`). Stored on the attempt,
   * so its failure and abandon carry the same.
   */
  device?: ConnectDevice | null
  /** Continues the attempt it supersedes (Facebook's business leg): inherit its `client`. */
  continuesAttempt?: boolean
  /** Instagram only: the reconnect that turns creator reads on. Kept on the attempt, not the event. */
  creatorReads?: boolean
}): Promise<void> {
  const isMeta = args.platform === 'instagram' || args.platform === 'facebook'
  // The server-side half of abandonment: the sweep in /api/cron/connect-sweep
  // reads this document. Fail-soft on its own, so it never costs the event.
  const device =
    (await recordConnectAttempt({
      userId: args.userId,
      workspaceId: args.workspaceId,
      platform: args.platform,
      isReconnect: args.isReconnect,
      surface: args.surface,
      loginType: isMeta ? args.loginType : undefined,
      device: isMeta ? args.device : undefined,
      continuesAttempt: args.continuesAttempt,
      ...(args.creatorReads ? { creatorReads: true } : {}),
    })) ?? null
  try {
    await captureServer(args.userId, EVENTS.SOCIAL_CONNECT_STARTED, {
      platform: args.platform,
      workspace_id: args.workspaceId,
      is_reconnect: args.isReconnect,
      connect_surface: args.surface,
      ...(args.switchAccount ? { switch_account: true } : {}),
      ...(args.recovery ? { from_recovery: args.recovery } : {}),
      ...(args.businessAccess ? { business_access: true } : {}),
      ...(args.flowId ? { connect_flow_id: args.flowId } : {}),
      ...instagramLoginProps(args.platform, args.loginType, args.loginVariantSource),
      ...metaConnectDeviceProps(args.platform, device ?? args.device),
    })
  } catch (error) {
    // error-reporting: log-only — reporting an analytics failure needs analytics;
    // /health carries the bridge counters instead
    console.error('[social-connect-analytics] start capture failed', error)
  }
}

/** Never throws. A failed capture must not break an OAuth callback. */
export async function captureSocialConnected(ctx: SocialConnectContext): Promise<void> {
  await closeConnectAttempts({ userId: ctx.userId, platform: ctx.platform, status: 'connected', connectedNote: ctx.connectedNote })
  try {
    const counts = await countActiveAccounts(ctx.workspaceId)
    const socialCount = counts?.total ?? null
    const billableAccounts = await countBillableForPerson(ctx.userId)
    // Per user, not the constant: a comped account is never a payer, and this
    // property is what every paid/free funnel splits on.
    const allowance = await getAccountAllowance(ctx.userId)
    await captureServer(
      ctx.userId,
      EVENTS.SOCIAL_ACCOUNT_CONNECTED,
      {
        platform: ctx.platform,
        workspace_id: ctx.workspaceId,
        via: ctx.via,
        // A reconnect is not activation. Counting the two together makes a
        // user fixing an expired token look like a new connection.
        is_reconnect: ctx.isReconnect,
        ...(ctx.accountCount !== undefined ? { account_count: ctx.accountCount } : {}),
        ...(ctx.connectedNote ? { connected_note: ctx.connectedNote } : {}),
        ...(socialCount !== null ? { social_count_after: socialCount } : {}),
        ...instagramLoginProps(ctx.platform, ctx.loginType),
      },
      {
        set: {
          // What the activation email names in its prompts ("my last 10
          // Instagram posts"). The slug; the email's Liquid turns it into a name.
          last_connected_platform: ctx.platform,
          ...(counts ? { social_count: counts.total, text_account_count: counts.text } : {}),
          // Keeps the tier current for people who never trigger a billing event at all:
          // connect two accounts, stay inside the
          // allowance, never see a checkout.
          ...(billableAccounts !== null
            ? await billingPersonProperties(ctx.userId, billableAccounts, allowance)
            : {}),
        },
      }
    )
  } catch (error) {
    // error-reporting: log-only — reporting an analytics failure needs analytics;
    // /health carries the bridge counters instead
    console.error('[social-connect-analytics] capture failed', error)
  }
}

/**
 * A named connect failure.
 *
 * `reason` is the error code already in the redirect URL, so these stay in
 * step with what the user actually sees. Deliberately NOT emitted from the
 * pre-state branches (`missing_parameters`, bad state): there is no user id
 * there, and an event that cannot be joined to a person inflates counts
 * without answering anything.
 */
export async function captureSocialConnectFailed(args: {
  userId: string | undefined | null
  workspaceId?: string
  platform: string
  reason: string
  /**
   * The recovery UI this failure sends the user to, when it has one rather
   * than a toast (`facebook_page_guide` for Facebook's no-Pages outcome).
   */
  recoveryShown?: string
  /** For a refused typed input: what it looked like, never the text (Telegram's `channelInputShape`). */
  inputShape?: string
  /** Instagram and Facebook only: which Meta flow failed (`login_type`). */
  loginType?: MetaLoginType
  /**
   * The connect route refused it before sending the user to the provider
   * (`connect-limit-precheck.ts`), rather than the callback after it. Only
   * ever `true`, so the property is present on the pre-check's events alone.
   */
  refusedBeforeOauth?: true
  /** The provider's OAuth `error` code (`invalid_grant`), for a token-exchange refusal. */
  providerError?: string
  /** The provider's `error_description`, for a token-exchange refusal. */
  providerErrorDescription?: string
  /**
   * Instagram and Facebook only: the device of a failure that has no attempt
   * to read it from (a refusal before OAuth). Otherwise the attempt this
   * failure closes supplies it, as `social_connect_started` reported it.
   */
  device?: ConnectDevice | null
}): Promise<void> {
  let attemptDevice: ConnectDevice | null = null
  if (args.userId) {
    attemptDevice =
      (await closeConnectAttempts({ userId: args.userId, platform: args.platform, status: 'failed', reason: args.reason })) ?? null
  }
  try {
    await captureServer(args.userId, EVENTS.SOCIAL_CONNECT_FAILED, {
      platform: args.platform,
      workspace_id: args.workspaceId ?? null,
      reason: args.reason,
      ...(args.recoveryShown ? { recovery_shown: args.recoveryShown } : {}),
      ...(args.inputShape ? { input_shape: args.inputShape } : {}),
      ...(args.refusedBeforeOauth ? { refused_before_oauth: true } : {}),
      ...(args.providerError ? { provider_error: args.providerError } : {}),
      ...(args.providerErrorDescription ? { provider_error_description: args.providerErrorDescription } : {}),
      ...instagramLoginProps(args.platform, args.loginType),
      ...metaConnectDeviceProps(args.platform, attemptDevice ?? args.device),
    })
  } catch (error) {
    // error-reporting: log-only — reporting an analytics failure needs analytics;
    // /health carries the bridge counters instead
    console.error('[social-connect-analytics] failure capture failed', error)
  }
}

/**
 * An unhandled failure inside an OAuth callback.
 *
 * These handlers catch, log, and redirect the user to an error page — so they
 * never throw, `onRequestError` never fires, and every one of the eight was
 * invisible to Error Tracking. The only trace was `social_connect_failed`,
 * which counts the outcome but carries no stack and cannot say what broke.
 *
 * The complement of `captureSocialConnectFailed`, not a replacement: that
 * records "the connection did not happen", this records "our code threw while
 * trying". A user clicking Deny produces the first and must not produce the
 * second.
 *
 * `stage` is what makes an issue actionable without opening it — "threads
 * failed at token_exchange" names the file and the function. It is also why
 * the fingerprint is per (platform, stage) and nothing else: at most 8 x 4
 * issues, each accumulating across every user who hits it.
 */
export async function reportSocialCallbackError(args: {
  error: unknown
  platform: string
  stage: 'token_exchange' | 'profile_fetch' | 'persist' | 'callback'
  userId?: string | null
  workspaceId?: string | null
}): Promise<void> {
  await reportServerError(args.error, 'socials.callback', {
    distinctId: args.userId ?? undefined,
    $exception_fingerprint: `socials.callback:${args.platform}:${args.stage}`,
    platform: args.platform,
    stage: args.stage,
    workspaceId: args.workspaceId ?? null,
  })
}

/**
 * An account was disconnected. The churn signal, and the partner of
 * `social_account_connected`.
 *
 * Lives here rather than in `billing-analytics.ts` because it is the symmetric
 * half of the connect event and belongs beside it; the billing delta rides as
 * properties. `billing-analytics.ts` stays purely about money state.
 *
 * WHY IT CANNOT COME FROM STRIPE: disconnecting *inside* the free allowance
 * moves no quantity at all, so it produces nothing in Stripe whatsoever — and
 * that is exactly the population whose churn you most want to see, because they
 * were about to become payers. Even above the allowance, Stripe shows 3 -> 2
 * with no platform and no actor.
 *
 * Emitted by the route, not the browser, because billing state is not
 * client-writable — which is why the route exists at all.
 */
export async function captureSocialAccountDisconnected(args: {
  userId: string | undefined | null
  platform?: string | null
  workspaceId?: string | null
  /** True when a Stripe seat actually came off. False inside the allowance. */
  releasedASeat: boolean
  quantityFrom?: number | null
  quantityTo?: number | null
  billableAccounts?: number | null
  /** A repeat of a disconnect that already happened; not new churn. */
  alreadyReleased: boolean
  /** Scheduled posts on the account moved back to draft by the disconnect. */
  movedToDraft?: number
}): Promise<void> {
  try {
    await captureServer(
      args.userId,
      EVENTS.SOCIAL_ACCOUNT_DISCONNECTED,
      {
        platform: args.platform ?? null,
        workspace_id: args.workspaceId ?? null,
        released_a_seat: args.releasedASeat,
        quantity_from: args.quantityFrom ?? null,
        quantity_to: args.quantityTo ?? null,
        already_released: args.alreadyReleased,
        moved_to_draft: args.movedToDraft ?? 0,
      },
      // Only when the count is known. A failed sync costs one property, never
      // the event — and writing a guessed seat count would be worse than
      // writing none, because every later funnel would trust it.
      typeof args.billableAccounts === 'number'
        ? {
            set: {
              billable_accounts: args.billableAccounts,
              is_paying: isPayingForAccounts(
                args.billableAccounts,
                args.userId ? await getAccountAllowance(args.userId) : FREE_ACCOUNT_ALLOWANCE
              ),
            },
          }
        : undefined
    )
  } catch (error) {
    // error-reporting: log-only — reporting an analytics failure needs analytics;
    // /health carries the bridge counters instead
    console.error('[social-connect-analytics] disconnect capture failed', error)
  }
}

/**
 * Redirect a failed connect AND count it, in one call.
 *
 * `captureSocialConnectFailed` alone was wired to only some sites, because
 * nothing forces the pairing: an error redirect is one `NextResponse.redirect`
 * and the capture is a separate line somebody has to remember. They drifted
 * exactly as you would expect: most of the callbacks' error redirects had no
 * capture call, Facebook's `no_facebook_pages` branch among them, so a
 * failed connect could leave nothing between `social_connect_started` and the
 * missing `social_account_connected` to read.
 *
 * Returning the `NextResponse` means the call site is still a single `return`,
 * so there is no shape in which the redirect happens and the capture does not.
 *
 * `userId` is optional because the pre-state branches genuinely do not have
 * one — a bad `state` blob is unattributable. Those still redirect; they just
 * capture nothing, which is the documented behaviour of the helper below.
 */
export async function redirectWithConnectFailure(args: {
  userId: string | undefined | null
  workspaceId?: string
  platform: string
  reason: string
  redirectUrl: string
  recoveryShown?: string
  /** Instagram and Facebook only: which Meta flow failed (`login_type`). */
  loginType?: MetaLoginType
  /** The provider's OAuth `error` code, for a token-exchange refusal. */
  providerError?: string
  /** The provider's `error_description`, for a token-exchange refusal. */
  providerErrorDescription?: string
}): Promise<NextResponse> {
  if (args.userId) {
    await captureSocialConnectFailed({
      userId: args.userId,
      workspaceId: args.workspaceId,
      platform: args.platform,
      reason: args.reason,
      recoveryShown: args.recoveryShown,
      loginType: args.loginType,
      providerError: args.providerError,
      providerErrorDescription: args.providerErrorDescription,
    })
  }
  return NextResponse.redirect(args.redirectUrl)
}
