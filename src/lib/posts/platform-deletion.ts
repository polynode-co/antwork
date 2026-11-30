/**
 * Platforms Antwork cannot delete a published post from.
 *
 * - TikTok has no delete endpoint at all.
 * - Instagram deletes media only through "Instagram API with Facebook Login"
 *   (graph.facebook.com + a Facebook user token). Antwork connects Instagram
 *   with Instagram Login, whose tokens that endpoint rejects ("Cannot parse
 *   access token", code 190).
 *
 * YouTube deletes only where the channel holds a scope that can: `videos.delete`
 * needs `youtube`, `youtube.force-ssl` or `youtubepartner`, and a channel holds
 * none of them unless its owner was asked for `youtube.force-ssl`
 * (`youtubeForceSslRequestedFor`). Without it
 * every delete answers 403 `ACCESS_TOKEN_SCOPE_INSUFFICIENT` (#3669), so the
 * caller says whether the owner holds it (`youtubeManage`); unsaid, it does not.
 *
 * One rule, read by the delete cascade (which reports instead of queueing a
 * task bound to fail) and by the confirmation dialog (which does not offer it).
 * Client-safe: who holds the YouTube scope is decided on the server.
 */
export const PLATFORMS_WITHOUT_DELETE = ['tiktok', 'instagram'] as const

export interface PlatformDeletionContext {
  /** The channel's owner holds `youtube.force-ssl`, so `videos.delete` can work. */
  youtubeManage?: boolean
}

export function canDeleteFromPlatform(platform: string, context: PlatformDeletionContext = {}): boolean {
  if (platform === 'youtube') return context.youtubeManage === true
  return !(PLATFORMS_WITHOUT_DELETE as readonly string[]).includes(platform)
}

/** Where a published YouTube video is removed by hand: its page in YouTube Studio. */
export function youtubeStudioVideoUrl(videoId: string): string {
  return `https://studio.youtube.com/video/${encodeURIComponent(videoId)}/edit`
}
