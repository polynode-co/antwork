/**
 * The recovery path Connections shows when Facebook returns no Pages
 * (`FacebookPageRecovery`). Stamped on `social_connect_failed` as
 * `recovery_shown`, and on the retry's `social_connect_started` as
 * `from_recovery`, so the funnel can see whether the panel recovers anyone.
 *
 * Its own module, not an export of the component: the callback and connect
 * routes are server code and must not import a client component.
 */
export const FACEBOOK_PAGE_RECOVERY = 'facebook_page_guide'

/**
 * A connect the connect route escalated to business access by itself, because
 * this user's last plain connect came back with no Pages (`facebook-no-pages.ts`).
 * Stamped as `recovery` on `social_connect_started`, so the funnel can tell it
 * from a retry the user pressed in the panel.
 */
export const FACEBOOK_AUTO_BUSINESS = 'facebook_auto_business'

/**
 * The second leg of one connect: the plain grant came back with no Pages, and
 * the callback sent the user straight back to Meta's dialog with business
 * access instead of to an error. Stamped as `recovery` on that leg's
 * `social_connect_started`, beside the `connect_flow_id` both legs share.
 */
export const FACEBOOK_AUTO_CONTINUE = 'facebook_auto_continue'

/**
 * The guide Connections shows after a Facebook connect comes back declined
 * (`connect_cancelled`, `user_denied`), stamped as `recovery` on the retry
 * launched from it (#3055), so the funnel can see whether it helps.
 */
export const FACEBOOK_DECLINE_GUIDE = 'facebook_decline_guide'

/**
 * The panel Connections shows when a Facebook connect came back with only
 * Pages the workspace already had (`facebook_no_new_page`), stamped as
 * `recovery` on the retry launched from it.
 */
export const FACEBOOK_NO_NEW_PAGE_GUIDE = 'facebook_no_new_page_guide'

/**
 * The panel Connections shows when a Facebook grant cut off Pages connected
 * before (`facebook-lost-pages.ts`), stamped as `recovery` on its retry.
 */
export const FACEBOOK_PAGES_LOST_GUIDE = 'facebook_pages_lost_guide'

/**
 * The connect link's page asks to keep the connected Pages ticked
 * (`KEEP_PAGES_PARAM`, added by the connect route), and its Continue says the
 * person has read it (`PAGES_NOTED_PARAM`), so the route goes on to Meta.
 */
export const KEEP_PAGES_PARAM = 'keepPages'
export const PAGES_NOTED_PARAM = 'pagesNoted'

/** The `recovery` a retry from `FacebookPageRecovery` carries, by the panel's reason. */
export function facebookPanelRecovery(reason: string): string {
  if (reason === 'declined') return FACEBOOK_DECLINE_GUIDE
  if (reason === 'no_new_page') return FACEBOOK_NO_NEW_PAGE_GUIDE
  if (reason === 'pages_lost') return FACEBOOK_PAGES_LOST_GUIDE
  return FACEBOOK_PAGE_RECOVERY
}

/** Meta's own "create a Page" flow. */
export const FACEBOOK_CREATE_PAGE_URL = 'https://www.facebook.com/pages/create'
