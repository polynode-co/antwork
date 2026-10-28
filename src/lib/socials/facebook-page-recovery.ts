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

/** Meta's own "create a Page" flow. */
export const FACEBOOK_CREATE_PAGE_URL = 'https://www.facebook.com/pages/create'
