import { NextResponse } from 'next/server'
import {
  redirectWithConnectFailure,
  reportSocialCallbackError,
} from '@/lib/social-connect-analytics'
import type { InstagramLoginType } from '@/lib/socials/instagram-login-type'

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
  /** Instagram only: which Meta flow's callback this is. */
  loginType?: InstagramLoginType
}): Promise<NextResponse> {
  const verdict = classifyTokenExchangeFailure(args.status, args.body)
  const connections = `${process.env.APP_URL}/workspace/${args.workspaceId}/connections`

  console.error(`${args.platform} token exchange failed (${verdict}):`, args.body)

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
    // `platform` so the toast can name it. The code alone reads as "something
    // broke"; the likeliest cause on Google and LinkedIn is a code that expired
    // or was spent by an earlier delivery, and a retry fixes both.
    redirectUrl: `${connections}?error=token_exchange_failed&platform=${args.platform}`,
  })
}
