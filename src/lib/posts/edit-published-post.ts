/**
 * Change the text of a post that is already live, on the platform itself.
 *
 * The one writer behind every surface: the post details dialog
 * (`POST /api/posts/[postId]/live-edit`), MCP `update_post` on a published post
 * (the agent's `update-post` route) and `PATCH /api/v1/posts/{id}`. Which
 * platforms allow it, and how, is `live-edit-platforms.ts`.
 *
 * Text only, except on YouTube, where the title, the description, caption
 * tracks and the playlist can change too (`youtube` below, through
 * `edit-published-youtube.ts`, behind the `youtube.force-ssl` gate), and the
 * custom thumbnail on every channel (`youtube.upload` is enough, #3568). The
 * platform is changed first, and the post document only once the platform
 * said yes, so Antwork never shows copy that is not live.
 *
 * Refused, with nothing changed:
 * - a post that is not published, or has no platform post id to edit;
 * - a platform with no edit (`unsupported`);
 * - YouTube where the channel was not asked for `youtube.force-ssl`
 *   (`youtube_manage_unavailable`), or its token lacks it (`reconnect_required`);
 * - text over the platform's limit, or empty;
 * - a workspace that requires approval, unless the owner is editing: a live
 *   edit would otherwise go out with no one approving the new copy;
 * - the platform's own refusal (`platform_error`, with its message), or
 *   Pinterest refusing Antwork's app access (`app_access_refused`).
 */

import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import type { SocialAccount, UserTag } from '@/types/database';
import { validateTextForPlatform, type Platform } from '@/lib/platforms/common/text-validations';
import { editOnLinkedIn } from '@/lib/platforms/linkedin/editor';
import { editOnFacebook } from '@/lib/platforms/facebook/editor';
import { editOnMastodon } from '@/lib/platforms/mastodon/editor';
import { editOnTelegram } from '@/lib/platforms/telegram/editor';
import { editOnDiscord } from '@/lib/platforms/discord/editor';
import { editOnGoogleBusiness } from '@/lib/platforms/google-business/editor';
import { editOnPinterest } from '@/lib/platforms/pinterest/editor';
import { editOnSlack } from '@/lib/platforms/slack/editor';
import { isPinterestAppAccessRefused } from '@/lib/platforms/common/error-parser';
import { canEditLive, type LiveEditPlatform } from './live-edit-platforms';
import { editPublishedYouTube, type YouTubeLiveChange, type YouTubeLiveResult } from './edit-published-youtube';

type Json = Record<string, unknown>;

export interface EditPublishedPostInput {
  postId: string;
  /** The verified user making the edit. */
  actorId: string;
  /** The workspace the caller acts in (internal and API routes); omitted on the web, which checks membership. */
  workspaceId?: string;
  /** The post doc, when the caller already read it. */
  post?: Json;
  /** The new text. On YouTube it is the description, unless `youtube.description` is given. */
  text?: string;
  /** YouTube only: what else changes on the live video. */
  youtube?: YouTubeLiveChange;
  surface: 'web' | 'mcp' | 'api';
}

export type LiveEditRefusal =
  | { kind: 'not_found' }
  | { kind: 'forbidden' }
  | { kind: 'not_published' }
  | { kind: 'unsupported'; platform: string }
  | { kind: 'no_platform_post'; platform: string }
  | { kind: 'invalid_text'; message: string }
  | { kind: 'approval_required' }
  | { kind: 'account_unavailable'; platform: string }
  | { kind: 'platform_error'; platform: string; message: string }
  | { kind: 'app_access_refused'; platform: string }
  | { kind: 'invalid_change'; message: string }
  /** `thumbnailAlone`: the change also held a thumbnail, which can change by itself. */
  | { kind: 'youtube_manage_unavailable'; studioUrl?: string; thumbnailAlone?: boolean }
  /** `thumbnails.set` refused: the channel has no verified phone number (403), or set too many thumbnails lately (429). */
  | { kind: 'youtube_thumbnail_refused'; reason: 'unverified_channel' | 'rate_limited' }
  | { kind: 'reconnect_required'; platform: string; scopes: string[] };

export type EditPublishedPostOutcome =
  | {
      ok: true;
      postId: string;
      platform: LiveEditPlatform | 'youtube';
      publishedUrl?: string;
      editedAt: string;
      /** YouTube: what changed on the video, and what did not. */
      youtube?: YouTubeLiveResult;
    }
  | { ok: false; refusal: LiveEditRefusal };

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Is this post live on a platform: the same reading `editRefusal` makes. */
export function isLivePost(post: Json): boolean {
  if (post.status === 'published') return true;
  return isObject(post.platformStatus)
    && Object.values(post.platformStatus).some((s) => s === 'success' || (isObject(s) && s.status === 'success'));
}

/** The platform's post id and link for the post's bound platform, when it went out there. */
function livePlatformPost(post: Json, platform: string): { postId: string; publishedUrl?: string } | null {
  const status = isObject(post.platformStatus) ? post.platformStatus[platform] : undefined;
  if (!isObject(status) || status.status !== 'success' || typeof status.postId !== 'string' || !status.postId) return null;
  return {
    postId: status.postId,
    ...(typeof status.publishedUrl === 'string' && status.publishedUrl ? { publishedUrl: status.publishedUrl } : {}),
  };
}

async function editOnPlatform(
  platform: LiveEditPlatform,
  account: SocialAccount,
  platformPostId: string,
  text: string,
  post: Json,
): Promise<void> {
  const content = isObject(post.content) ? post.content : {};
  const hasMedia = Array.isArray(content.mediaUrls) && content.mediaUrls.length > 0;
  switch (platform) {
    case 'linkedin':
      return editOnLinkedIn(account, platformPostId, text, content.userTags as UserTag[] | undefined);
    case 'facebook':
      return editOnFacebook(account, platformPostId, text);
    case 'mastodon':
      return editOnMastodon(account, platformPostId, text);
    case 'telegram':
      return editOnTelegram(account, platformPostId, text, hasMedia);
    case 'discord':
      return editOnDiscord(account, platformPostId, text);
    case 'google_business':
      return editOnGoogleBusiness(account, platformPostId, text);
    case 'pinterest':
      return editOnPinterest(account, platformPostId, text);
    case 'slack':
      return editOnSlack(account, platformPostId, text);
  }
}

export async function editPublishedPost(input: EditPublishedPostInput): Promise<EditPublishedPostOutcome> {
  const { postId, actorId, surface } = input;
  const db = getAdminDb();
  const postRef = db.collection('posts').doc(postId);

  let post = input.post;
  if (!post) {
    const snap = await postRef.get();
    if (!snap.exists) return { ok: false, refusal: { kind: 'not_found' } };
    post = snap.data() ?? {};
  }
  if (post.deletedAt) return { ok: false, refusal: { kind: 'not_found' } };
  const workspaceId = post.workspaceId as string | undefined;
  if (input.workspaceId !== undefined) {
    if (workspaceId !== input.workspaceId) return { ok: false, refusal: { kind: 'not_found' } };
  } else if (!(await isWorkspaceMember(actorId, workspaceId))) {
    return { ok: false, refusal: { kind: 'forbidden' } };
  }

  if (!isLivePost(post)) return { ok: false, refusal: { kind: 'not_published' } };
  const platform = typeof post.platform === 'string' ? post.platform : '';
  if (platform !== 'youtube' && !canEditLive(platform)) return { ok: false, refusal: { kind: 'unsupported', platform } };
  const live = livePlatformPost(post, platform);
  if (!live) return { ok: false, refusal: { kind: 'no_platform_post', platform } };

  const accountId = typeof post.accountId === 'string' ? post.accountId : '';
  const accountSnap = accountId ? await db.collection('social_accounts').doc(accountId).get() : null;
  const accountData = accountSnap?.exists ? (accountSnap.data() ?? {}) : null;
  if (!accountData || accountData.workspaceId !== workspaceId) {
    return { ok: false, refusal: { kind: 'account_unavailable', platform } };
  }

  // A workspace that requires approval: the new copy would go out with no one
  // approving it. Its owner, who decides what is approved, may still edit.
  let ownerId: string | undefined;
  if (workspaceId) {
    const workspace = (await db.collection('workspaces').doc(workspaceId).get()).data() ?? {};
    ownerId = typeof workspace.ownerId === 'string' ? workspace.ownerId : undefined;
    const settings = isObject(workspace.settings) ? workspace.settings : {};
    if (settings.requireApproval === true && workspace.ownerId !== actorId) {
      return { ok: false, refusal: { kind: 'approval_required' } };
    }
  }

  const account = {
    id: accountSnap!.id,
    ...accountData,
    connectedAt: accountData.connectedAt?.toDate?.(),
    lastSyncAt: accountData.lastSyncAt?.toDate?.(),
    expiresAt: accountData.expiresAt?.toDate?.(),
  } as SocialAccount;

  if (platform === 'youtube') {
    const outcome = await editPublishedYouTube({
      post,
      postRef,
      account,
      ownerId: typeof accountData.ownerId === 'string' ? accountData.ownerId : ownerId,
      videoId: live.postId,
      text: input.text,
      change: input.youtube ?? {},
      actorId,
    });
    if (!outcome.ok) return outcome;
    await captureServer(
      actorId,
      EVENTS.POST_EDITED_LIVE,
      { platform, post_id: postId, edit_surface: surface, youtube_changes: outcome.result.changed },
      undefined,
      surface === 'mcp' ? { surface: 'mcp' } : undefined,
    );
    return {
      ok: true,
      postId,
      platform: 'youtube',
      editedAt: outcome.editedAt,
      youtube: outcome.result,
      ...(live.publishedUrl ? { publishedUrl: live.publishedUrl } : {}),
    };
  }
  if (!canEditLive(platform)) return { ok: false, refusal: { kind: 'unsupported', platform } };

  const content = isObject(post.content) ? post.content : {};
  const hasMedia = Array.isArray(content.mediaUrls) && content.mediaUrls.length > 0;
  const text = (input.text ?? '').trim();
  if (!text) return { ok: false, refusal: { kind: 'invalid_text', message: 'The new text is empty.' } };
  const accountLimit = typeof accountData.maxCharacters === 'number' ? accountData.maxCharacters : undefined;
  const validation = validateTextForPlatform(platform as Platform, text, accountLimit, { hasMedia });
  if (!validation.valid) {
    return { ok: false, refusal: { kind: 'invalid_text', message: validation.error || `The text is over the ${platform} limit.` } };
  }

  try {
    await editOnPlatform(platform, account, live.postId, text, post);
  } catch (error) {
    // error-reporting: log-only — the platform refused the edit (expired
    // token, post removed on their side, its own validation). A product
    // outcome, returned to the user with the platform's words.
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[live-edit] %s refused the edit of post %s:', platform, postId, message);
    // Pinterest refusing Antwork's app, not the token: its raw JSON told the
    // user nothing and read as a defect (#3231). A reconnect cannot fix it.
    if (platform === 'pinterest' && isPinterestAppAccessRefused(message)) {
      return { ok: false, refusal: { kind: 'app_access_refused', platform } };
    }
    return { ok: false, refusal: { kind: 'platform_error', platform, message: message.slice(0, 500) } };
  }

  const now = Timestamp.now();
  await postRef.update({
    'content.text': text,
    editedAt: now,
    editedBy: actorId,
    updatedAt: now,
    updatedBy: actorId,
  });
  await captureServer(
    actorId,
    EVENTS.POST_EDITED_LIVE,
    { platform, post_id: postId, edit_surface: surface },
    undefined,
    surface === 'mcp' ? { surface: 'mcp' } : undefined,
  );
  return { ok: true, postId, platform, editedAt: now.toDate().toISOString(), ...(live.publishedUrl ? { publishedUrl: live.publishedUrl } : {}) };
}
