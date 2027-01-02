/**
 * What one Facebook callback got back from Meta, read so a connect that added
 * nothing can be told apart from one that worked.
 *
 * A repeat connect that comes back with only the Pages the workspace already
 * has looks like a success from the outside: `social_account_connected`
 * fires and Connections says "connected". Whether Meta never showed its Page
 * picker, or the person could not grant the Page they wanted, was not in any
 * log. So each callback logs one line with the counts and ids (never names),
 * and the callback answers a connect with no new Page with its own notice.
 */

/** The notice Connections answers with `FacebookPageRecovery`'s no-new-Page panel. */
export const FACEBOOK_NO_NEW_PAGE = 'facebook_no_new_page'

/** The `ConnectedNote` of a connect whose grant cut off Pages connected before (`facebook-lost-pages.ts`). */
export const FACEBOOK_PAGES_LOST = 'facebook_pages_lost'

/**
 * The landing's param naming the Pages a grant cut off, beside whatever outcome
 * it carries: comma-separated `social_accounts` ids, never Page names. The page
 * looks the names up among the accounts it may already read.
 */
export const LOST_PAGES_PARAM = 'lostPages'

const ACCOUNT_DOC_ID = /^[A-Za-z0-9_-]{1,64}$/

export function parseLostPages(value: string | null | undefined): string[] {
  return (value ?? '')
    .split(',')
    .filter((id) => ACCOUNT_DOC_ID.test(id))
    .slice(0, 50)
}

/** `url` with the lost Pages on it; unchanged when there are none. */
export function withLostPages(url: string, accountIds: readonly string[]): string {
  if (accountIds.length === 0) return url
  return `${url}${url.includes('?') ? '&' : '?'}${LOST_PAGES_PARAM}=${accountIds.join(',')}`
}

/** Page names in one line for a sentence: the first five, then how many more. */
export function pageNamesLine(names: readonly string[]): string {
  const shown = names.slice(0, 5).join(', ')
  return names.length > 5 ? `${shown} (+${names.length - 5})` : shown
}

/** What `/me/permissions` said, permission names only. Null when it could not be read. */
export type FacebookPermissionSummary = { granted: string[]; declined: string[] }

/**
 * The permissions the token holds, as `/me/permissions` lists them. Best
 * effort: it only feeds the log line, so any failure is null and the connect
 * goes on.
 */
export async function readFacebookPermissions(accessToken: string): Promise<FacebookPermissionSummary | null> {
  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/me/permissions?access_token=${encodeURIComponent(accessToken)}`
    )
    if (!res.ok) return null
    const body = (await res.json()) as { data?: Array<{ permission?: unknown; status?: unknown }> }
    const rows = Array.isArray(body.data) ? body.data : []
    const named = (status: string) =>
      rows
        .filter((r) => r.status === status && typeof r.permission === 'string')
        .map((r) => r.permission as string)
        .sort()
    return { granted: named('granted'), declined: named('declined') }
  } catch (error) {
    // error-reporting: log-only — the permission list only feeds the callback's
    // log line; the connect does not depend on it.
    console.warn('[facebook] could not read granted permissions', error instanceof Error ? error.message : error)
    return null
  }
}

/**
 * True when a new connect (not a reconnect of one Page) returned Pages and
 * every one of them was already connected in this workspace: Meta handed back
 * the earlier grant, so whatever Page the person meant to add did not come.
 */
export function addedNoNewFacebookPage(args: {
  pageIds: readonly string[]
  alreadyConnectedIds: ReadonlySet<string>
  isReconnect: boolean
}): boolean {
  if (args.isReconnect || args.pageIds.length === 0) return false
  return args.pageIds.every((id) => args.alreadyConnectedIds.has(id))
}

/**
 * The one log line per Facebook callback. Counts, Page ids and permission
 * names: no Page names, no tokens, nothing about the person.
 */
export function facebookCallbackLogLine(args: {
  flowId?: string | null
  loginType: string
  businessAccess: boolean
  isReconnect: boolean
  pageIds: readonly string[]
  /** Null on the no-Pages branch, which never reads the workspace's accounts. */
  newPageIds: readonly string[] | null
  permissions: FacebookPermissionSummary | null
}): Record<string, unknown> {
  return {
    flow_id: args.flowId || null,
    login_type: args.loginType,
    business_access: args.businessAccess,
    is_reconnect: args.isReconnect,
    page_count: args.pageIds.length,
    page_ids: [...args.pageIds],
    new_page_count: args.newPageIds ? args.newPageIds.length : null,
    new_page_ids: args.newPageIds ? [...args.newPageIds] : null,
    granted_count: args.permissions ? args.permissions.granted.length : null,
    granted: args.permissions ? args.permissions.granted : null,
    declined: args.permissions ? args.permissions.declined : null,
  }
}
