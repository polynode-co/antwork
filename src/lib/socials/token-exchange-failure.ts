import { NextResponse } from 'next/server'
import {
  redirectWithConnectFailure,
  reportSocialCallbackError,
} from '@/lib/social-connect-analytics'
import type { MetaLoginType } from '@/lib/socials/instagram-login-type'
import { findSiblingConnect } from '@/lib/socials/sibling-connect'

/**
 * What a provider's refusal at the token endpoint actually means.
 *
 * The eight callbacks used to treat every non-OK token response the same way,
 * and the two shapes they chose were both wrong:
 *
 *  - instagram, facebook and threads `throw`, so the refusal lands in the
 *    generic `catch` and files an `$exception` at `stage: 'callback'`, even for
 *    `This authorization code has been used` —
 *    Meta declining a *duplicate delivery* of a callback whose sibling request
 *    was, at that moment, successfully connecting the account. There was no
 *    line of our code to change, which is the whole test for that tier.
 *  - linkedin, pinterest, tiktok, x and youtube return a bare
 *    `NextResponse.redirect`, so they file nothing at all — not even
 *    `social_connect_failed`, because they bypass `redirectWithConnectFailure`.
 *    A genuine token-endpoint outage on those five is invisible on both
 *    surfaces.
 *
 * So the question a callback needs answered is not "did it fail" but "whose
 * fault is it", and that is readable from the response:
 *
 *  - `code_replayed` — the code was already redeemed. Somebody delivered this
 *    callback twice; the other delivery owns the outcome. Not a failure at all.
 *  - `code_rejected`  — the code is dead for an ordinary reason: expired, or
 *    already consumed in a way the provider will not distinguish (Google and
 *    LinkedIn both answer a plain `invalid_grant` either way). A real-world
 *    outcome to count, not a defect.
 *  - `unexpected`     — anything else. A 5xx, `invalid_client` on credentials
 *    we set, a body we cannot parse. This is ours, and keeps the `$exception`.
 *
 * `unexpected` is the default on purpose. The benign cases are enumerated; a
 * response nobody has seen before is the one worth a page.
 */
export type TokenExchangeVerdict = 'code_replayed' | 'code_rejected' | 'unexpected'

/**
 * Phrasings that say, unambiguously, "this code was already redeemed".
 *
 * Meta (instagram/facebook/threads) and TikTok are the only providers that
 * separate a replay from an expiry in words. Everyone else collapses both into
 * `invalid_grant` below, which is why a duplicate callback on Google or
 * LinkedIn can only ever be classified as `code_rejected` — correct, just less
 * specific, and still nowhere near the `$exception` tier.
 */
const REPLAYED_PATTERNS = [
  'authorization code has been used',
  'code has already been used',
  'has been used',
  'already been redeemed',
  'already redeemed',
  // Instagram Login's wording for a code already spent. On prd 2026-10-29 it
  // came 0.7s after the same code had connected the account (Safari, twice),
  // so the secret was demonstrably fine; a wrong secret answers `Error
  // validating client secret` instead, which stays `unexpected`.
  'must provide a valid client_secret and code',
]

/**
 * Phrasings for a code that is simply no longer good.
 *
 * Matched only on a 4xx: the same word in a 500 body is not the provider
 * making a judgement about our request.
 */
const REJECTED_PATTERNS = [
  'invalid_grant',
  'invalid_request',
  'invalid_code',
  'authorization code',
  'expired',
]

/**
 * A token-endpoint refusal, carried out of a helper that cannot redirect.
 *
 * Only threads needs this: its exchange lives in `exchangeCodeForToken`, away
 * from the `workspaceId` and `userId` the redirect needs, so the status and
 * body have to travel. Everywhere else the exchange is inline and the call site
 * returns directly.
 *
 * Branded rather than identified by `instanceof`. A custom Error thrown in one
 * module and caught in another is a different class once Next has split them
 * into separate chunks, and the check silently fails in prd only.
 */
export class TokenExchangeError extends Error {
  readonly isTokenExchangeError = true as const

  constructor(
    readonly status: number,
    readonly body: string
  ) {
    super(`Token exchange failed (${status})`)
    this.name = 'TokenExchangeError'
  }
}

export function isTokenExchangeError(error: unknown): error is TokenExchangeError {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { isTokenExchangeError?: boolean }).isTokenExchangeError === true
  )
}

/**
 * The provider's own reason, from an OAuth error body.
 *
 * RFC 6749's `error` / `error_description` (Google, LinkedIn, TikTok, X), or
 * Meta's `error_type` / `error_message`, flat or under `error`. Codes and
 * provider prose only, never a token: a refusal body carries none.
 */
export function readProviderError(body: string): { error?: string; description?: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    // error-reporting: log-only — a non-JSON body; the caller logs it raw.
    return {}
  }
  if (!parsed || typeof parsed !== 'object') return {}
  const top = parsed as Record<string, unknown>
  const inner = top.error && typeof top.error === 'object' ? (top.error as Record<string, unknown>) : top
  const pick = (...values: unknown[]) => {
    const found = values.find((v) => typeof v === 'string' && v.length > 0)
    return typeof found === 'string' ? found.slice(0, 200) : undefined
  }
  return {
    error: pick(top.error, inner.type, inner.error_type, top.error_type),
    description: pick(top.error_description, inner.message, inner.error_message, top.error_message),
  }
}

export function classifyTokenExchangeFailure(
  status: number,
  body: string
): TokenExchangeVerdict {
  const haystack = body.toLowerCase()

  if (REPLAYED_PATTERNS.some((p) => haystack.includes(p))) {
    return 'code_replayed'
  }

  // `invalid_client` is a 400/401 too, and it means OUR credentials are wrong —
  // a config defect, and exactly the kind of thing worth being paged for. It is
  // checked before the rejection patterns because a body carrying it may well
  // also carry the word `invalid_request`.
  if (haystack.includes('invalid_client') || haystack.includes('unauthorized_client')) {
    return 'unexpected'
  }

  if (status >= 400 && status < 500 && REJECTED_PATTERNS.some((p) => haystack.includes(p))) {
    return 'code_rejected'
  }

  return 'unexpected'
}

/**
 * The single `return` a callback makes when the token exchange refuses.
 *
 * Returning the `NextResponse` keeps the call site one statement, for the same
 * reason `redirectWithConnectFailure` does: there is no arrangement in which
 * the redirect happens and the reporting does not.
 *
 * On a replay the user is sent to the connections page with NO error code.
 * Telling somebody their connection failed while the sibling request is writing
 * the account is worse than telling them nothing — it is a red toast over a
 * working connection, which is what prd showed on 2026-09-20. `notice` carries
 * the softer message instead, and the timing is why it exists rather than
 * silence: the winning request finished 850ms AFTER the losing one redirected,
 * so the page can load before the account is on it.
 *
 * No `social_connect_failed` on that path either. The connection did not fail;
 * counting it would put a phantom drop-off in the funnel the event exists to
 * measure.
 */
export async function respondToTokenExchangeFailure(args: {
  status: number
  body: string
  platform: string
  userId?: string | null
  workspaceId: string
  /** The person who connected, when not the billing owner (`connectActorId`). */
  actorId?: string | null
  /** Instagram only: which Meta flow's callback this is. */
  loginType?: MetaLoginType
}): Promise<NextResponse> {
  const verdict = classifyTokenExchangeFailure(args.status, args.body)
  const connections = `${process.env.APP_URL}/workspace/${args.workspaceId}/connections`
  const providerError = readProviderError(args.body)

  // One structured WARNING line naming the provider's reason. The plain
  // `console.error` this replaced landed in Cloud Run without a severity, so
  // the 2026-11-22 YouTube failures had no WARNING/ERROR line to find (#3226).
  console.warn(
    JSON.stringify({
      severity: 'WARNING',
      message: `${args.platform} token exchange failed (${verdict})`,
      platform: args.platform,
      verdict,
      status: args.status,
      provider_error: providerError.error ?? null,
      provider_error_description: providerError.description ?? null,
      body: providerError.error ? undefined : args.body.slice(0, 300),
    })
  )

  if (verdict !== 'unexpected') {
    // Google and LinkedIn call a spent code `invalid_grant`, like an expired
    // one, so a duplicate delivery reads as `code_rejected` there. Whichever
    // verdict, if the same person's earlier delivery already reached the
    // picker or connected the account, the user goes there instead of to a
    // red toast, and nothing is counted as failed (which would also close the
    // sibling's live connect attempt).
    const sibling = await findSiblingConnect({
      platform: args.platform,
      workspaceId: args.workspaceId,
      userId: args.userId,
      actorId: args.actorId,
    })
    if (sibling) {
      console.log(
        JSON.stringify({
          severity: 'INFO',
          message: `${args.platform} token exchange refused a duplicate callback; sent to the sibling's outcome`,
          platform: args.platform,
          verdict,
        })
      )
      return NextResponse.redirect(sibling)
    }
  }

  if (verdict === 'code_replayed') {
    return NextResponse.redirect(`${connections}?notice=connect_duplicate`)
  }

  if (verdict === 'unexpected') {
    await reportSocialCallbackError({
      error: new Error(`Token exchange failed (${args.status}): ${args.body.slice(0, 300)}`),
      platform: args.platform,
      stage: 'token_exchange',
      userId: args.userId,
      workspaceId: args.workspaceId,
    })
  }

  return redirectWithConnectFailure({
    userId: args.userId,
    workspaceId: args.workspaceId,
    platform: args.platform,
    reason: 'token_exchange_failed',
    loginType: args.loginType,
    providerError: providerError.error,
    providerErrorDescription: providerError.description,
    // `platform` so the toast can name it. The code alone reads as "something
    // broke"; the likeliest cause on Google and LinkedIn is a code that expired
    // or was spent by an earlier delivery, and a retry fixes both.
    redirectUrl: `${connections}?error=token_exchange_failed&platform=${args.platform}`,
  })
}
