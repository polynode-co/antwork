/**
 * The recovery path Connections shows when YouTube finds no channel on the
 * Google account the user picked (`YouTubeChannelRecovery`). Stamped on
 * `social_connect_failed` as `recovery_shown`, and on the retry's
 * `social_connect_started` as `from_recovery`, like the Facebook Page panel.
 *
 * Its own module, not an export of the component: the callback and connect
 * routes are server code and must not import a client component.
 */
export const YOUTUBE_CHANNEL_RECOVERY = 'youtube_channel_guide'

/** YouTube's own "create a channel" flow, for the signed-in Google account. */
export const YOUTUBE_CREATE_CHANNEL_URL = 'https://www.youtube.com/create_channel'
