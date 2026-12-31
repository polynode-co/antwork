import type { ConnectPlatform } from '@/lib/connections/connect-intent'

/**
 * What the first-account step sends the user back to their AI to do.
 *
 * The step used to end on a prompt to copy and "you can close this tab", so the
 * user landed back in their AI with an empty chat and had to paste. The card on
 * Connections already opened the AI with the prompt in it (`aiChatUrl`), and a stalled user
 * who saw it took that link over the copy. This is the same
 * hand-off, worded for where the user is:
 *
 * - no account yet: connect one from the chat (`get_connection_urls`);
 * - an account just connected: draft the first post for it, asking for the
 *   photo or video up front where the platform will not publish without one.
 */
export type FirstAccountIntent =
  | { kind: 'connect' }
  | { kind: 'first_post'; platform: ConnectPlatform; media: 'photo_or_video' | 'video' | null }

/**
 * The media a first post on `platform` cannot publish without. Mirrors the
 * required media in `media-specs.ts`: YouTube takes only video,
 * Instagram, Pinterest and TikTok an image or a video.
 */
const REQUIRED_MEDIA: Partial<Record<ConnectPlatform, 'photo_or_video' | 'video'>> = {
  instagram: 'photo_or_video',
  pinterest: 'photo_or_video',
  tiktok: 'photo_or_video',
  youtube: 'video',
}

export function firstAccountIntent(connected: ConnectPlatform | null): FirstAccountIntent {
  if (!connected) return { kind: 'connect' }
  return { kind: 'first_post', platform: connected, media: REQUIRED_MEDIA[connected] ?? null }
}

/** The message key under `firstAccount.handoff` for an intent's prompt. */
export function firstAccountPromptKey(intent: FirstAccountIntent): string {
  if (intent.kind === 'connect') return 'connectPrompt'
  if (intent.media === 'video') return 'postPromptVideo'
  if (intent.media === 'photo_or_video') return 'postPromptMedia'
  return 'postPrompt'
}
