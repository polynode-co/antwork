/**
 * Platforms Antwork cannot delete a published post from.
 *
 * - TikTok has no delete endpoint at all.
 * - Instagram deletes media only through "Instagram API with Facebook Login"
 *   (graph.facebook.com + a Facebook user token). Antwork connects Instagram
 *   with Instagram Login, whose tokens that endpoint rejects ("Cannot parse
 *   access token", code 190).
 *
 * One list, read by the delete cascade (which reports instead of queueing a
 * task bound to fail) and by the confirmation dialog (which does not offer it).
 */
export const PLATFORMS_WITHOUT_DELETE = ['tiktok', 'instagram'] as const

export function canDeleteFromPlatform(platform: string): boolean {
  return !(PLATFORMS_WITHOUT_DELETE as readonly string[]).includes(platform)
}
