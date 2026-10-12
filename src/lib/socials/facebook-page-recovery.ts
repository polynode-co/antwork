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

/** Meta's own "create a Page" flow. */
export const FACEBOOK_CREATE_PAGE_URL = 'https://www.facebook.com/pages/create'
