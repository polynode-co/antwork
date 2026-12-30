/**
 * An Instagram connect declined in Facebook's dialog (Unified Login), #3067.
 *
 * Meta ends that dialog as `access_denied` when the user stops at its
 * Business portfolio or Page step, or unticks a permission, exactly as with
 * Facebook itself (#3055). A user who declined it on Instagram could go straight
 * back into the same dialog, because the silent one-try fallback to Instagram's
 * own login (`preferInstagramLoginNext`) did not reach them. Connections shows a
 * panel with that choice in the open.
 *
 * "Reconnect with Facebook login" (creator reads) is the exception: Instagram's
 * own login can never read other creators, so its decline comes back with the
 * account's id (`accountId`) and the panel offers only that reconnect again (#496).
 *
 * Stamped on `social_connect_failed` as `recovery_shown`. Its own module, not
 * an export of the component: the callbacks are server code.
 */
export const INSTAGRAM_DECLINE_GUIDE = 'instagram_decline_guide'

/** The query param the callback adds so Connections knows the decline was in Facebook's dialog. */
export const INSTAGRAM_DECLINED_VIA_PARAM = 'declinedVia'
