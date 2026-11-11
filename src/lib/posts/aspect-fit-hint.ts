/**
 * The agent's way out of `image_aspect_ratio`: `add_media(fit=…)`, which
 * replaces the image with a copy fitted to the platform's ratio
 * (`fit-post-media.ts`). Added only on the agent's internal routes. The
 * composer offers its own buttons beside the error (validation-bar.tsx); the
 * REST API has no fit yet, so its refusal keeps its own words.
 *
 * `mediaUrl` is the image when it is not on the post yet (an append a
 * scheduled post refused): the call then adds it, fitted.
 */

type Json = Record<string, unknown>;

export const ASPECT_FIT_NEXT_STEP =
  'Call fixWith: add_media with fit="crop" replaces the image with a copy cropped around its subject to the nearest ratio the ' +
  'platform takes; fit="pad" keeps the whole picture on a blurred background instead. The original stays in the ' +
  'library. Ask the user which when the edges matter.';

export function withAspectFit(refusal: Json, postId: string, mediaUrl?: string): Json {
  if (refusal.error !== 'image_aspect_ratio' || !postId) return refusal;
  return {
    ...refusal,
    nextStep: ASPECT_FIT_NEXT_STEP,
    fixWith: {
      tool: 'add_media',
      arguments: { ...(mediaUrl ? { media_urls: [mediaUrl] } : {}), attach_to_post_ids: [postId], fit: 'crop' },
    },
  };
}
