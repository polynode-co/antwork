/**
 * The checks every dispatch runs before a post is committed: publish, schedule,
 * retry and a reschedule. Over the character limit, no text where the platform
 * needs it, the required media missing or the wrong kind, a video over the
 * platform's length, no TikTok audience, a Slack post with no channel, a YouTube
 * spoken language that is not a language code. Each refusal names the composer link
 * that fixes it (`editUrl` / `mediaUrl` / `settingsUrl`).
 *
 * `assessPost(post, {phase: 'dispatch'})` is the rule; this is where the routes
 * reach it. The agent's internal routes (`publish-post`, `schedule-post`,
 * `retry-post`), the web's retry and edit-to-schedule, and `createPosts` for a
 * post created scheduled or published now all refuse here, before quota or
 * Cloud Tasks, what the platform would reject later.
 *
 * Account health (a dead token, an unpaid account) is not here: it is
 * `accountDispatchRefusal` (`account-guard.ts`), which the agent's routes run
 * first, because its refusal carries reconnect links signed for the actor.
 */

import { assessPost, type MediaLookups, type ReadinessPost } from './post-readiness';

type Json = Record<string, unknown>;

/** The codes `dispatchRefusal` answers with. Stable: the agent and the API read them. */
export const DISPATCH_GUARD_CODES = [
  'over_character_limit',
  'text_required',
  'media_required',
  'unsupported_media',
  'video_too_long',
  'video_too_short',
  'video_unsupported',
  'media_too_large',
  'image_aspect_ratio',
  'tiktok_privacy_required',
  'slack_channel_required',
  'instagram_tag_unavailable',
  'pinterest_link_blocked',
  'invalid_thread',
  // A stored setting the platform refuses: a YouTube spoken language that is not a language code (#3614).
  'invalid_option',
] as const;

/**
 * The refusal for this stored post, or null when it can be dispatched.
 * `post` is the document as stored (`content.*`) or hoisted; `lookups` lets a
 * caller checking several posts share one set of library reads.
 */
export async function dispatchRefusal(
  postId: string | null,
  post: Json,
  workspaceId: string,
  lookups?: MediaLookups
): Promise<Json | null> {
  const { refusal } = await assessPost({ ...(post as ReadinessPost), id: postId, workspaceId }, {
    phase: 'dispatch',
    workspaceId,
    lookups,
  });
  return refusal;
}
