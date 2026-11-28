import { safeReturnPath } from '@/lib/safe-return-url'

/**
 * The outcome of a social connect, for a browser that came back from it signed
 * out (#3574).
 *
 * A connect link from an AI's chat (`get_connection_urls`) needs no Antwork
 * sign-in up to the platform's own login, but every OAuth callback returns to
 * `/workspace/<id>/connections?success=…`, `?error=…` or `?select=…`, which
 * needs one. So a phone that never signed in to Antwork lands on `/login` with
 * that page in `returnUrl`, and the sign-in page used to say nothing about the
 * connect: a YouTube channel that had connected, or a connect the plan's
 * account limit had refused, both looked like "sign in".
 *
 * This reads the outcome back out of `returnUrl` so `/login` can say it. Only
 * what the callback's own params say: the platform and a code. Nothing here
 * reads, or could show, anything of the workspace.
 */

export type ConnectRefusal =
  /** Over the plan's account limit, or past the self-serve ceiling. */
  | 'account_limit'
  /** A member connecting past what the owner pays for. */
  | 'owner_must_approve'
  /** The account is parked behind a checkout that was closed. */
  | 'billing_cancelled'
  /** The person pressed Cancel on the platform's consent screen. */
  | 'cancelled'
  /** The platform's login outlasted the connect's state. */
  | 'expired'
  /** YouTube: the Google account picked has no channel. */
  | 'no_channel'
  /** Instagram: a Personal account, which the API does not serve. */
  | 'instagram_personal'
  /** Facebook: no Page came back. */
  | 'no_facebook_pages'
  /** Anything else: the connect did not finish. */
  | 'failed'

export type SignedOutConnectResult =
  | { kind: 'connected'; platform: string | null; already: boolean }
  | { kind: 'refused'; platform: string | null; reason: ConnectRefusal }
  | { kind: 'select'; platform: string | null }

const CONNECTIONS_PATH = /^\/(?:[a-z]{2}\/)?workspace\/[A-Za-z0-9]{1,40}\/connections\/?$/
const PLATFORM = /^[a-z_]{1,30}$/

const REFUSALS: Record<string, ConnectRefusal> = {
  plan_account_limit: 'account_limit',
  account_limit_reached: 'account_limit',
  social_account_limit_reached: 'account_limit',
  social_account_ceiling_reached: 'account_limit',
  owner_must_approve: 'owner_must_approve',
  account_billing_cancelled: 'billing_cancelled',
  connect_cancelled: 'cancelled',
  facebook_user_denied: 'cancelled',
  connect_expired: 'expired',
  no_channel_found: 'no_channel',
  instagram_personal_account: 'instagram_personal',
  no_facebook_pages: 'no_facebook_pages',
  no_facebook_pages_retry_business: 'no_facebook_pages',
}

function platformParam(value: string | null): string | null {
  return value && PLATFORM.test(value) ? value : null
}

/**
 * The connect outcome a `/login?returnUrl=…` carries, or null when the return
 * is anywhere but a callback's landing on Connections.
 */
export function signedOutConnectResult(
  returnUrl: string | null | undefined,
  origin: string
): SignedOutConnectResult | null {
  if (!returnUrl) return null
  const path = safeReturnPath(returnUrl, origin, '')
  if (!path) return null
  const url = new URL(path, origin)
  if (!CONNECTIONS_PATH.test(url.pathname)) return null
  const q = url.searchParams

  const success = q.get('success')
  const connected = success ? /^([a-z_]+)_connected$/.exec(success) : null
  if (connected && !q.get('error')) {
    return { kind: 'connected', platform: platformParam(connected[1]), already: Boolean(q.get('already')) }
  }

  const error = q.get('error')
  if (error) {
    return {
      kind: 'refused',
      platform: platformParam(q.get('platform')),
      reason: REFUSALS[error] ?? 'failed',
    }
  }

  const select = q.get('select')
  if (select && q.get('sessionId')) return { kind: 'select', platform: platformParam(select) }

  return null
}

/** Whether signing in is the way on from this outcome, rather than the chat. */
export function signInFinishes(result: SignedOutConnectResult): boolean {
  if (result.kind === 'select') return true
  if (result.kind !== 'refused') return false
  return result.reason === 'account_limit' || result.reason === 'billing_cancelled'
}
