import { getAdminStorage } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import {
  MEDIA_DELETED_MESSAGE,
  MEDIA_NOT_IN_LIBRARY_MESSAGE,
  PreflightRejectionError,
} from '../common/error-parser';
import {
  extractFirebaseStorageUrl,
  isPathMediaType,
  resolveMediaContentType,
} from '../common/media-specs';
import { assertTextValidForPlatform } from '../common/text-validations';
import {
  executeWebhook,
  isWebhookGone,
  messageUrl,
  type DiscordAttachment,
  type WebhookCredentials,
} from './api';

/**
 * Publish one post to a Discord channel through its webhook.
 *
 *   content      the post copy, at most 2000 characters
 *   attachments  up to 10 images and videos, as multipart `files[n]`
 *
 * Mentions never ping (`allowed_mentions.parse = []`, see `api.ts`). The
 * returned message id is the post id; the link needs the server and channel
 * ids stored on the account at connect.
 */

export const DISCORD_MAX_ATTACHMENTS = 10;
/**
 * Discord's per-file upload limit for a server without boosts. A boosted
 * server takes more, but the webhook cannot tell us which this is, so the
 * floor is the rule (and `platform-rules.json` says so).
 */
export { DISCORD_ATTACHMENT_MAX_BYTES } from '../common/media-file-rules';
import { DISCORD_ATTACHMENT_MAX_BYTES } from '../common/media-file-rules';

/** The webhook id and token, from where the connect route stored them. */
export function webhookCredentialsFor(account: Pick<SocialAccount, 'accountId' | 'accessToken'>): WebhookCredentials {
  if (!account.accountId || !account.accessToken) {
    // "(401)" so the publish route reads it as a dead connection, not bad copy.
    throw new Error('Discord webhook is missing its token (401). Please reconnect your Discord channel in Settings > Social Connections.');
  }
  return { id: account.accountId, token: account.accessToken };
}

/** Read the post's media out of the workspace's storage. */
async function loadAttachments(mediaUrls: string[]): Promise<DiscordAttachment[]> {
  const bucket = getAdminStorage().bucket();
  const out: DiscordAttachment[] = [];
  for (const mediaUrl of mediaUrls) {
    const storageUrl = extractFirebaseStorageUrl(mediaUrl);
    const pathMatch = storageUrl?.match(/\/o\/(.+?)\?/);
    if (!pathMatch?.[1]) throw new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE);
    const path = decodeURIComponent(pathMatch[1]);
    const isVideo = isPathMediaType(path, 'video');
    if (!isVideo && !isPathMediaType(path, 'image')) {
      throw new PreflightRejectionError(
        `Discord posts take images and videos, not this file: ${path.split('/').pop()}.`,
      );
    }
    const file = bucket.file(path);
    const [exists] = await file.exists();
    if (!exists) throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);
    const [metadata] = await file.getMetadata();
    // Checked on the metadata before the download: a 200 MB video is refused
    // without pulling it into memory.
    const size = Number(metadata.size ?? 0);
    if (size > DISCORD_ATTACHMENT_MAX_BYTES) {
      throw new PreflightRejectionError(
        `Discord takes files up to 10 MB on a server without boosts, and ${path.split('/').pop()} is ${(size / 1024 / 1024).toFixed(1)} MB. Use a smaller file.`,
      );
    }
    const [buffer] = await file.download();
    const ext = path.split('.').pop() || (isVideo ? 'mp4' : 'jpg');
    out.push({
      filename: `${out.length + 1}.${ext.toLowerCase()}`,
      contentType: resolveMediaContentType(metadata.contentType, ext, isVideo),
      buffer,
    });
  }
  return out;
}

export async function publishToDiscord(
  account: SocialAccount,
  post: ScheduledPost,
): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  const text = post.content?.text?.trim() || '';
  assertTextValidForPlatform('discord', text);

  const mediaUrls = post.content?.mediaUrls ?? [];
  if (mediaUrls.length > DISCORD_MAX_ATTACHMENTS) {
    throw new PreflightRejectionError(
      `Discord messages take up to ${DISCORD_MAX_ATTACHMENTS} attachments, and this one has ${mediaUrls.length}. Remove ${mediaUrls.length - DISCORD_MAX_ATTACHMENTS}.`,
    );
  }
  const creds = webhookCredentialsFor(account);
  const attachments = await loadAttachments(mediaUrls);

  let message;
  try {
    message = await executeWebhook(creds, text, attachments);
  } catch (error) {
    // error-reporting: log-only — rethrown to the publish route, which
    // classifies every publish failure; this only words the dead-webhook case
    if (isWebhookGone(error)) {
      // "(401)" whatever Discord answered (404 Unknown Webhook is the usual
      // one): the route flags the account and answers "reconnect".
      throw new Error(
        'Discord webhook was deleted or its URL reset (401): Unknown Webhook. Please reconnect your Discord channel in Settings > Social Connections.',
      );
    }
    throw error;
  }

  return {
    postId: message.id,
    publishedUrl:
      messageUrl(account.discordGuildId, message.channel_id || account.discordChannelId, message.id) ?? undefined,
  };
}
