import { composeUrl } from '@/lib/compose/compose-focus';
import { assessPost, checkTextForPublish, dispatchText, type MediaLookups } from '@/lib/posts/post-readiness';
import { publicRefusalCode } from './refusal-codes';
import { serializePost, type PublicPost } from './serialize';
import { clientLinkNames } from '@/lib/posts/approval-summary';
import { publishedPostPreview } from '@/lib/media/post-preview';
import { youtubeExtrasCheck, type YouTubeExtrasNotice } from '@/lib/platforms/youtube/extras-notice';

/**
 * What a created post still needs before it can publish, on each
 * `post_result` of `POST /api/v1/posts`.
 *
 * It is `assessPost`'s draft phase, the check behind the MCP draft result and
 * the composer's validation bar, reduced to flags a program branches on. A
 * scheduled or publish-now post that was accepted has already passed the
 * dispatch guards, so its blocker is null; a draft says what the publish
 * would be refused for, in the same public code the refusal would carry.
 */
export interface PostReadiness {
  /** Weighted as the platform counts (X: links 23, emoji 2). */
  characterCount: number;
  characterLimit: number | null;
  overLimit: boolean;
  /** The platform needs media (or another kind of media) this post does not have. */
  mediaRequired: boolean;
  /** A setting only the account owner can choose is unset: TikTok's audience. */
  settingsRequired: boolean;
  /** The reason a publish would be refused right now, or null. */
  publishBlocker: string | null;
}

export interface ReadinessInput {
  postId: string;
  workspaceId: string;
  platform: string;
  accountId: string;
  /** As stored: hashtags already folded in. */
  text: string;
  mediaUrls: string[];
  /** Keyed by account id, as stored. */
  platformMetadata: unknown;
  userTags?: unknown;
  lookups?: MediaLookups;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export async function postReadiness(input: ReadinessInput): Promise<PostReadiness> {
  const { platform, accountId, text, platformMetadata } = input;
  const draft = await assessPost(
    {
      id: input.postId,
      platform,
      accountId,
      text,
      mediaUrls: input.mediaUrls,
      platformMetadata,
      userTags: input.userTags,
    },
    { phase: 'draft', workspaceId: input.workspaceId, lookups: input.lookups },
  );

  const own = isObject(platformMetadata) && isObject(platformMetadata[accountId]) ? platformMetadata[accountId] : {};
  // In the order a publish checks them: text, media, the owner's settings,
  // then Pinterest's board (`createPosts` checks it last).
  const engineBlocker = draft.chars.overLimit
    ? 'over_character_limit'
    : ((checkTextForPublish(platform, text, { publishType: own.publishType, hasMedia: input.mediaUrls.length > 0 })?.error as string | undefined) ??
      (draft.mediaRequired ? 'media_required' : null) ??
      ((draft.publishBlocker?.error as string | undefined) ?? null) ??
      (draft.settingsRequired ? 'tiktok_privacy_required' : null) ??
      (platform === 'pinterest' && !own.boardId ? 'pinterest_board_required' : null));

  return {
    characterCount: draft.chars.characterCount,
    characterLimit: draft.chars.characterLimit ?? null,
    overLimit: Boolean(draft.chars.overLimit),
    mediaRequired: Boolean(draft.mediaRequired),
    settingsRequired: Boolean(draft.settingsRequired),
    publishBlocker: engineBlocker ? publicRefusalCode(engineBlocker) : null,
  };
}

/** The post in the Antwork composer, and with its settings panel open: where a person fixes what the API cannot. */
export function postResultLinks(
  workspaceId: string,
  postId: string | null,
): { editUrl: string | null; settingsUrl: string | null } {
  return {
    editUrl: composeUrl(workspaceId, postId),
    settingsUrl: composeUrl(workspaceId, postId, 'settings'),
  };
}

export type PostDetail = PublicPost & {
  readiness: PostReadiness | null;
  editUrl: string | null;
  settingsUrl: string | null;
  /** A published post's first library file as a small JPEG on api.antwork.io (`media/post-preview.ts`). */
  previewUrl?: string;
  /** That file's length in seconds, when it is a video the library measured. */
  durationSeconds?: number;
} & Partial<YouTubeExtrasNotice>;

/**
 * A stored post as every endpoint that answers with one post returns it
 * (`GET`, `PATCH`, `PUT .../media`, publish and schedule): the public post,
 * what it still needs before it can publish, and where a person fixes what
 * the API cannot (a TikTok audience, a Pinterest board). A published post
 * needs nothing, so its readiness is null.
 */
export async function postDetail(postId: string, data: Record<string, unknown>, lookups?: MediaLookups): Promise<PostDetail> {
  const workspaceId = String(data.workspaceId ?? '');
  const content = isObject(data.content) ? data.content : {};
  const platform = typeof data.platform === 'string' ? data.platform : '';
  const accountId = typeof data.accountId === 'string' ? data.accountId : '';
  const readiness =
    data.status !== 'published' && platform && accountId
      ? await postReadiness({
          postId,
          workspaceId,
          platform,
          accountId,
          text: dispatchText({ platform, content: content as never }),
          mediaUrls: Array.isArray(content.mediaUrls) ? (content.mediaUrls as string[]) : [],
          platformMetadata: data.platformMetadata,
          userTags: content.userTags,
          lookups,
        })
      : null;
  // A YouTube upload's playlist or captions the publisher will skip (#3460):
  // said while the post can still be changed, never on a published one.
  const extras =
    data.status !== 'published' && workspaceId
      ? await youtubeExtrasCheck(workspaceId)(platform, data.platformMetadata, accountId)
      : null;
  return {
    ...serializePost(postId, data, await clientLinkNames([data])),
    readiness,
    ...postResultLinks(workspaceId, postId),
    ...(extras ?? {}),
    ...(await publishedPostPreview(workspaceId, data)),
  };
}
