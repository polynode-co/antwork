/**
 * `?accountId=` and `?platform=` on the compose page: a link that opens a new
 * post for one account (the "went quiet" email's button).
 *
 * The link can be clicked long after it was written, so the account is looked
 * up when the page opens: that account when it can still publish, else another
 * one on the same platform, else none, which is the plain composer.
 */

const ACCOUNT_PARAM = 'accountId'
const PLATFORM_PARAM = 'platform'

export interface ComposeTarget {
  accountId: string | null
  platform: string | null
}

const ID = /^[A-Za-z0-9_-]{1,128}$/
const read = (params: URLSearchParams, name: string) => {
  const value = params.get(name)
  return value && ID.test(value) ? value : null
}

/** The account a query string asks for; null when it names none, or opens a saved post. */
export function composeTargetFromSearch(search: string): ComposeTarget | null {
  const params = new URLSearchParams(search)
  if (params.get('postId')) return null
  const target = { accountId: read(params, ACCOUNT_PARAM), platform: read(params, PLATFORM_PARAM) }
  return target.accountId || target.platform ? target : null
}

/** The same request as a query string (`?accountId=…&platform=…`), or ''. */
export function composeTargetSearch(target: ComposeTarget | null): string {
  const params = new URLSearchParams()
  if (target?.accountId) params.set(ACCOUNT_PARAM, target.accountId)
  if (target?.platform) params.set(PLATFORM_PARAM, target.platform)
  const out = params.toString()
  return out ? `?${out}` : ''
}

/** The account to select, among those that can publish (`useSocialAccounts`). */
export function accountForTarget(
  target: ComposeTarget,
  accounts: ReadonlyArray<{ id: string; platform: string }>
): string | null {
  const match =
    accounts.find((a) => a.id === target.accountId) ?? accounts.find((a) => a.platform === target.platform)
  return match?.id ?? null
}

/** The URL without the request, or null when it has none: a reload keeps what the person picked since. */
export function withoutComposeTarget(href: string): string | null {
  const url = new URL(href)
  if (!url.searchParams.has(ACCOUNT_PARAM) && !url.searchParams.has(PLATFORM_PARAM)) return null
  url.searchParams.delete(ACCOUNT_PARAM)
  url.searchParams.delete(PLATFORM_PARAM)
  return url.toString()
}
