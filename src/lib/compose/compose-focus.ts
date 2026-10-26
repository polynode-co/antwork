/**
 * `?focus=` on the compose page: the deep links the MCP tools hand back
 * (`/workspace/{wid}/compose?postId={id}&focus=media|settings|schedule|publish`).
 *
 * The post card that used to live inside Claude and ChatGPT had its own Add
 * media, options and schedule controls. With the card gone, the tools answer
 * with a link into the web composer instead, and the link has to land on the
 * control the card would have shown, not on a composer the user then has to
 * search.
 *
 * Read once, after the post named by `postId` has loaded, then dropped from
 * the URL so a reload or a back navigation does not open the same picker
 * again. Anything else in the param does nothing.
 *
 * `publish` and `schedule` are a fresh draft's next steps, offered as buttons
 * by hosts that render result links (ChatGPT). Neither sends anything: the
 * link lands with the choice made, and the user's click in the composer is
 * what publishes. A link that published on open would fire on every link
 * preview and prefetch.
 */

export const COMPOSE_FOCUS_PARAM = 'focus'

export const COMPOSE_FOCUS_TARGETS = ['media', 'settings', 'schedule', 'publish'] as const

export type ComposeFocus = (typeof COMPOSE_FOCUS_TARGETS)[number]

/** A focus the canvas has been asked to honour. `id` lets the same target be asked for twice. */
export interface ComposeFocusRequest {
  target: ComposeFocus
  id: number
}

export function parseComposeFocus(value: string | null | undefined): ComposeFocus | null {
  if (!value) return null
  const v = value.trim().toLowerCase()
  return (COMPOSE_FOCUS_TARGETS as readonly string[]).includes(v) ? (v as ComposeFocus) : null
}

/** The `focus` param of a query string (`?a=1&focus=media`, with or without the `?`). */
export function readComposeFocus(search: string): ComposeFocus | null {
  return parseComposeFocus(new URLSearchParams(search).get(COMPOSE_FOCUS_PARAM))
}

/**
 * The URL without `focus`, or null when it has none, so the caller only
 * rewrites history when there is something to remove. Every other param,
 * `postId` included, is kept: reloading still reopens the post, it just does
 * not reopen the picker.
 */
export function withoutComposeFocus(href: string): string | null {
  const url = new URL(href)
  if (!url.searchParams.has(COMPOSE_FOCUS_PARAM)) return null
  url.searchParams.delete(COMPOSE_FOCUS_PARAM)
  return url.toString()
}

/**
 * What the canvas does for each focus. The two layouts do not have the same
 * controls: the phone has an Add media sheet and a schedule sheet instead of
 * the desktop dialog and the rail's date picker, and its options live in the
 * same drawer the review page uses rather than in a rail tab.
 */
export type ComposeFocusAction =
  | 'open-media-dialog'
  | 'open-media-sheet'
  | 'open-date-picker'
  | 'open-schedule-sheet'
  | 'open-options-rail'
  | 'open-options-drawer'
  | 'select-post-now'

export function composeFocusAction(
  target: ComposeFocus,
  { isMobile, readOnly }: { isMobile: boolean; readOnly: boolean }
): ComposeFocusAction | null {
  switch (target) {
    case 'media':
      // A scheduled post is read-only until it is unscheduled; attaching to it
      // would be refused, so the picker stays shut and the banner explains.
      if (readOnly) return null
      return isMobile ? 'open-media-sheet' : 'open-media-dialog'
    case 'schedule':
      if (readOnly) return null
      return isMobile ? 'open-schedule-sheet' : 'open-date-picker'
    case 'settings':
      return isMobile ? 'open-options-drawer' : 'open-options-rail'
    case 'publish':
      // Same rule as schedule: a scheduled post has to be unscheduled first.
      if (readOnly) return null
      return 'select-post-now'
  }
}

/**
 * The post open in the web composer, optionally with one panel open: the
 * `editUrl` / `mediaUrl` / `settingsUrl` / `publishUrl` / `scheduleUrl` links
 * every MCP post result carries. Null without both ids. A `focus` that is not
 * a target is left off, as the composer would ignore it anyway.
 *
 * Port of `_post_edit_url` (agent-service `server.py`);
 * `post-readiness-contract.test.ts` holds the two to the same URLs. The ids
 * are not encoded, matching it: both are Firestore ids.
 */
export function composeUrl(
  workspaceId: string | null | undefined,
  postId: string | null | undefined,
  focus?: string | null,
  baseUrl: string = process.env.APP_URL || 'https://antwork.io'
): string | null {
  if (!workspaceId || !postId) return null
  let url = `${baseUrl.replace(/\/+$/, '')}/workspace/${workspaceId}/compose?postId=${postId}`
  if (focus && (COMPOSE_FOCUS_TARGETS as readonly string[]).includes(focus)) url += `&focus=${focus}`
  return url
}
