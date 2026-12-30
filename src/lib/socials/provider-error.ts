import { NextResponse } from 'next/server'
import { readConnectStateOwner } from './oauth-state'
import { redirectWithConnectFailure } from '@/lib/social-connect-analytics'
import type { MetaLoginType } from '@/lib/socials/instagram-login-type'
import { FACEBOOK_DECLINE_GUIDE } from '@/lib/socials/facebook-page-recovery'
import { INSTAGRAM_DECLINED_VIA_PARAM, INSTAGRAM_DECLINE_GUIDE } from '@/lib/socials/instagram-decline-guide'

/**
 * The provider came back with `?error=` instead of a code.
 *
 * Every callback opens with this branch, and five of the eight (linkedin,
 * youtube, x, tiktok, pinterest) answered it with a bare `NextResponse.redirect`
 * — so a user pressing Cancel on the consent screen emitted nothing at all. `social_connect_started` with no
 * partner looked exactly like an event we had forgotten to wire.
 *
 * It also could not tell the user what happened. Pressing Cancel produced
 * "Failed to connect LinkedIn account" — a red toast blaming the connection for
 * a choice the user had just made.
 *
 * So this answers the one question the branch actually needs answered: did the
 * user decline, or did the provider fail? A decline is `user_denied` with its
 * own gentle message; anything else is `provider_error:<code>` under the
 * platform's existing failure code. Neither is an `$exception` — both are
 * real-world outcomes to count (AGENTS.md, product-event tier), and the pre-state
 * `missing_parameters` branches stay silent for the reason
 * `captureSocialConnectFailed` documents: no user to join them to.
 */

/**
 * The `error` (or Meta's `error_reason`) values that mean "the user said no".
 *
 * - `access_denied` — the OAuth 2.0 spec's own code, used by Google, X, TikTok,
 *   Pinterest and Meta.
 * - `user_cancelled_login` / `user_cancelled_authorize` — LinkedIn, for the
 *   login page and the consent page respectively.
 * - `user_denied` — Meta's `error_reason`, alongside `error=access_denied`.
 */
const DENIAL_CODES = new Set([
  'access_denied',
  'user_cancelled_login',
  'user_cancelled_authorize',
  'user_denied',
])

export function isUserDenial(error: string | null | undefined, errorReason?: string | null): boolean {
  return DENIAL_CODES.has(error ?? '') || DENIAL_CODES.has(errorReason ?? '')
}

/**
 * A provider's error code, made safe to put in an event property.
 *
 * Providers send short fixed codes, but the parameter is attacker-controlled, and
 * `reason` is a breakdown dimension — an unbounded value would split it into one
 * bucket per request.
 */
export function sanitizeProviderCode(error: string | null | undefined): string {
  const cleaned = (error ?? '').toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40)
  return cleaned || 'unknown'
}

/**
 * The workspace and user an OAuth `state` blob was minted for.
 *
 * Every callback encodes state as base64 JSON; some use the url-safe alphabet.
 * Node's `base64` decoder accepts both, so one reader serves all eight. Never
 * throws — a state we cannot read only means a less specific redirect.
 */
export function readConnectState(state: string | null | undefined): {
  workspaceId?: string
  userId?: string
  /** Signed states only: see `readConnectStateOwner`. */
  creatorReadsAccountId?: string
} {
  if (!state) return {}
  // Signed `payload.signature` states (every connect since the state was
  // signed). The base64-JSON parse below cannot read them, so a Cancel on
  // Instagram recorded nothing, left the attempt open for the sweep to call
  // "abandoned", and sent the user to /home instead of Connections.
  const signed = readConnectStateOwner(state)
  if (signed) return signed
  try {
    const decoded = JSON.parse(Buffer.from(state, 'base64').toString('utf-8')) as {
      workspaceId?: unknown
      userId?: unknown
    }
    return {
      workspaceId: typeof decoded.workspaceId === 'string' && decoded.workspaceId ? decoded.workspaceId : undefined,
      userId: typeof decoded.userId === 'string' && decoded.userId ? decoded.userId : undefined,
    }
  } catch {
    // error-reporting: log-only — the state blob is only read to pick a nicer
    // redirect and attribute the event; both degrade without it.
    return {}
  }
}

/**
 * The single `return` for a callback's provider-error branch.
 *
 * `failureCode` is what the user sees when this is NOT a decline — the
 * platform's existing `<platform>_auth_failed`, or something more specific the
 * caller already recognised (Meta's invalid scope, Instagram's tester role).
 */
export async function respondToProviderError(args: {
  platform: string
  state: string | null
  error: string | null
  errorReason?: string | null
  failureCode: string
  /** Instagram and Facebook only: which Meta flow's callback this is (`login_type`). */
  loginType?: MetaLoginType
}): Promise<NextResponse> {
  const { workspaceId, userId, creatorReadsAccountId } = readConnectState(args.state)
  const denied = isUserDenial(args.error, args.errorReason)

  const code = denied ? 'connect_cancelled' : args.failureCode
  const reason = denied
    ? 'user_denied'
    : args.failureCode === `${args.platform}_auth_failed`
      ? `provider_error:${sanitizeProviderCode(args.error)}`
      : args.failureCode

  console.warn(`${args.platform} OAuth returned an error:`, {
    error: args.error,
    errorReason: args.errorReason ?? null,
    classifiedAs: reason,
  })

  // An Instagram decline in Facebook's dialog (Unified Login) is answered with
  // its own guide (#3067), so Connections needs to know which dialog it was.
  const instagramViaFacebook = denied && args.platform === 'instagram' && args.loginType === 'unified'
  // The creator-reads reconnect also names its account, so trying again is that
  // reconnect and not a new connect (#496).
  const declined = instagramViaFacebook
    ? `&${INSTAGRAM_DECLINED_VIA_PARAM}=unified${creatorReadsAccountId ? `&accountId=${encodeURIComponent(creatorReadsAccountId)}` : ''}`
    : ''
  const query = `error=${code}&platform=${args.platform}${declined}`
  const redirectUrl = workspaceId
    ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?${query}`
    : `${process.env.APP_URL}/home?${query}`

  return redirectWithConnectFailure({
    userId,
    workspaceId,
    platform: args.platform,
    reason,
    redirectUrl,
    loginType: args.loginType,
    // A Facebook decline is answered with the decline guide, not a toast (#3055).
    ...(denied && args.platform === 'facebook' ? { recoveryShown: FACEBOOK_DECLINE_GUIDE } : {}),
    ...(instagramViaFacebook ? { recoveryShown: INSTAGRAM_DECLINE_GUIDE } : {}),
  })
}

/**
 * Any other way a callback gives up, as one `return`.
 *
 * The callbacks held a dozen bare `NextResponse.redirect(...?error=...)` lines
 * past the state decode — config missing, no access token, profile fetch
 * failed, and the outer `catch` itself on five platforms. Each put a toast in
 * front of the user and nothing in the funnel, so a platform whose profile
 * endpoint started refusing us would have shown up as users who "started and
 * never finished". Same reasoning as `redirectWithConnectFailure`: the capture
 * is part of the return, so it cannot be forgotten at a new call site.
 *
 * Pass `workspaceId`/`userId` when they are in scope; `state` is the fallback
 * for a `catch` that may have thrown before they were.
 */
export async function respondToConnectFailure(args: {
  platform: string
  code: string
  workspaceId?: string | null
  userId?: string | null
  state?: string | null
  /** The recovery panel Connections answers this code with, when it has one. */
  recoveryShown?: string
}): Promise<NextResponse> {
  const fromState = args.workspaceId && args.userId ? {} : readConnectState(args.state)
  const workspaceId = args.workspaceId || fromState.workspaceId
  const userId = args.userId || fromState.userId

  const query = `error=${args.code}&platform=${args.platform}`
  return redirectWithConnectFailure({
    userId,
    workspaceId: workspaceId || undefined,
    platform: args.platform,
    reason: args.code,
    recoveryShown: args.recoveryShown,
    redirectUrl: workspaceId
      ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?${query}`
      : `${process.env.APP_URL}/home?${query}`,
  })
}
