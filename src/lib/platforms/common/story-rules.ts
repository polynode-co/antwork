/**
 * A story's video cap, shorter than the platform's own (#3341).
 *
 * - Instagram: "Story Video Specifications ... Duration: 60 seconds maximum,
 *   3 seconds minimum" (IG User Media reference,
 *   https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media,
 *   checked 2026-11-25). The 3-second floor is the platform-wide Instagram one
 *   (`checkDurationTooShort`). Over 60, Instagram fails the container in
 *   processing, which reads as "couldn't process this video".
 * - Facebook: "A video story can not exceed 60 seconds." (Page Stories API,
 *   checked 2026-10-12; `facebook/story.ts`).
 *
 * No server imports: the readiness checks and the publishers both read these.
 */

const STORIES: Readonly<Record<string, { maxVideoSeconds: number; displayName: string }>> = {
  instagram: { maxVideoSeconds: 60, displayName: 'an Instagram Story' },
  facebook: { maxVideoSeconds: 60, displayName: 'a Facebook Story' },
};

export const INSTAGRAM_STORY_MAX_VIDEO_SECONDS = STORIES.instagram.maxVideoSeconds;
export const FACEBOOK_STORY_MAX_VIDEO_SECONDS = STORIES.facebook.maxVideoSeconds;

/** The story cap for this platform, or null where a story has none of its own. */
export function storyMaxVideoSeconds(platform: string | null | undefined): number | null {
  return STORIES[(platform || '').toLowerCase()]?.maxVideoSeconds ?? null;
}

/** "an Instagram Story", as the duration sentence names it. */
export function storyDisplayName(platform: string | null | undefined): string {
  return STORIES[(platform || '').toLowerCase()]?.displayName ?? 'a story';
}
