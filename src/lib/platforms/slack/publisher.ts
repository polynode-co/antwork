import { Readable } from 'node:stream';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import {
  MEDIA_DELETED_MESSAGE,
  MEDIA_NOT_IN_LIBRARY_MESSAGE,
  PreflightRejectionError,
} from '../common/error-parser';
import { extractFirebaseStorageUrl, isPathMediaType, resolveMediaContentType } from '../common/media-specs';
import { assertTextValidForPlatform } from '../common/text-validations';
import { SlackPublishError, callSlack, encodeSlackPostId, slackMessageUrl, slackTokenFor } from './api';
import { NO_SLACK_CHANNEL_MESSAGE, effectiveSlackChannel, legacySlackUpgrade, type SlackChannelRef } from './channels';

/**
 * Publish one post to a Slack channel, as the person who connected it. The
 * channel is the post's own (`platformMetadata[accountId].channelId`), else
 * the account's default (the last one used); with neither the post is
 * refused (`channels.ts`). On success the channel becomes the default.
 *
 *   no media     `chat.postMessage` with the text
 *   1-10 files   `files.getUploadURLExternal` + the bytes + one
 *                `files.completeUploadExternal` with `channel_id` and the text
 *                as `initial_comment`, so text and files are one message
 *
 * Limits (platform-rules.json): text 4,000 characters (chat.postMessage: "limit
 * the text field to 4,000 characters"), files up to 1 GB each (Slack help,
 * "Add files to Slack"), at most 10 per message (the same article: "up to 10
 * files").
 *
 * The text is sent as written, with only `&`, `<` and `>` escaped, as Slack
 * asks: otherwise `<!channel>` in a post would ping a whole channel.
 *
 * The upload flow answers with file ids, not the message: the message `ts`
 * (for the link and for delete) is read back from the file's `shares`
 * (`files.info`, `files:read`), which Slack fills in a moment after.
 */

export const SLACK_MAX_FILES = 10;
export const SLACK_FILE_MAX_BYTES = 1024 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 10 * 60_000;
/** How long to wait for Slack to record where the files were shared. */
const SHARE_POLL_ATTEMPTS = 5;
const SHARE_POLL_DELAY_MS = 800;

/** Slack's three control characters, escaped (docs.slack.dev, "Formatting text: escaping"). */
export function escapeSlackText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

interface StoredMedia {
  path: string;
  fileName: string;
  size: number;
  contentType: string;
}

/** Find the post's media in the workspace's storage, and refuse what Slack would. */
async function locateMedia(mediaUrls: string[]): Promise<StoredMedia[]> {
  const bucket = getAdminStorage().bucket();
  const out: StoredMedia[] = [];
  for (const mediaUrl of mediaUrls) {
    const storageUrl = extractFirebaseStorageUrl(mediaUrl);
    const pathMatch = storageUrl?.match(/\/o\/(.+?)\?/);
    if (!pathMatch?.[1]) throw new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE);
    const path = decodeURIComponent(pathMatch[1]);
    const fileName = path.split('/').pop() || 'file';
    const isVideo = isPathMediaType(path, 'video');
    if (!isVideo && !isPathMediaType(path, 'image')) {
      throw new PreflightRejectionError(`Antwork posts images and videos to Slack, not this file: ${fileName}.`);
    }
    const file = bucket.file(path);
    const [exists] = await file.exists();
    if (!exists) throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size ?? 0);
    if (size > SLACK_FILE_MAX_BYTES) {
      throw new PreflightRejectionError(`Slack takes files up to 1 GB, and ${fileName} is larger. Use a smaller file.`);
    }
    out.push({
      path,
      fileName,
      size,
      contentType: resolveMediaContentType(metadata.contentType, path.split('.').pop(), isVideo),
    });
  }
  return out;
}

/**
 * One file to Slack: an upload URL, then the bytes streamed from storage (a
 * video can be large, so it is never held in memory whole). Returns the id.
 */
async function uploadOne(token: string, media: StoredMedia): Promise<string> {
  const ticket = await callSlack<{ ok: boolean; upload_url?: string; file_id?: string }>('files.getUploadURLExternal', token, {
    filename: media.fileName,
    length: media.size,
  });
  if (!ticket.upload_url || !ticket.file_id) throw new SlackPublishError('files.getUploadURLExternal', 'no_upload_url');

  const stream = getAdminStorage().bucket().file(media.path).createReadStream();
  let res: Response;
  try {
    res = await fetch(ticket.upload_url, {
      method: 'POST',
      headers: { 'content-type': media.contentType, 'content-length': String(media.size) },
      body: Readable.toWeb(stream) as unknown as BodyInit,
      // Node's fetch needs this for a streamed body.
      duplex: 'half',
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    } as RequestInit & { duplex: 'half' });
  } catch (error) {
    // error-reporting: log-only — rethrown as a transient Slack failure the publish route retries
    stream.destroy();
    throw new SlackPublishError('file upload', error instanceof Error && error.name === 'TimeoutError' ? 'request_timeout' : 'network');
  }
  if (!res.ok) throw new SlackPublishError('file upload', `http_${res.status}`);
  return ticket.file_id;
}

type Shares = Record<string, { ts?: string }[] | undefined>;

/** The message `ts` the files were shared as in this channel, once Slack has recorded it. */
async function findShareTs(token: string, fileId: string, channelId: string): Promise<string> {
  for (let attempt = 0; attempt < SHARE_POLL_ATTEMPTS; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, SHARE_POLL_DELAY_MS));
    try {
      const info = await callSlack<{ ok: boolean; file?: { shares?: { public?: Shares; private?: Shares } } }>('files.info', token, {
        file: fileId,
      });
      const shares = info.file?.shares;
      const ts = shares?.public?.[channelId]?.[0]?.ts ?? shares?.private?.[channelId]?.[0]?.ts;
      if (ts) return ts;
    } catch (error) {
      // error-reporting: log-only — the post is already out; without the ts it only lacks a link
      console.warn('[slack] files.info failed while reading the share ts:', error instanceof Error ? error.message : error);
      return '';
    }
  }
  return '';
}

/** `chat.getPermalink`, or the link built from the team URL if that call fails. */
async function permalinkFor(token: string, account: SocialAccount, channel: string, ts: string): Promise<string | undefined> {
  try {
    const res = await callSlack<{ ok: boolean; permalink?: string }>('chat.getPermalink', token, {
      channel,
      message_ts: ts,
    });
    if (res.permalink) return res.permalink;
  } catch (error) {
    // error-reporting: log-only — the post is out; the link falls back to the one built below
    console.warn('[slack] chat.getPermalink failed:', error instanceof Error ? error.message : error);
  }
  return slackMessageUrl(account, encodeSlackPostId(channel, ts)) ?? undefined;
}

/**
 * The channel just used becomes the account's default (and a legacy
 * per-channel doc takes the workspace shape). Best effort: the post is out,
 * and a missed write only means the next post without a channel goes to the
 * previous default.
 */
async function rememberChannel(account: SocialAccount, channel: SlackChannelRef): Promise<void> {
  if (!account.id) return;
  const upgrade = legacySlackUpgrade(account) ?? {};
  if (account.defaultChannelId === channel.id && !Object.keys(upgrade).length) return;
  try {
    await getAdminDb().collection('social_accounts').doc(account.id).update({
      ...upgrade,
      defaultChannelId: channel.id,
      ...(channel.name ? { defaultChannelName: channel.name } : {}),
    });
  } catch (error) {
    // error-reporting: log-only — best-effort default, recovers on the next publish
    console.warn('[slack] could not record the default channel:', error instanceof Error ? error.message : error);
  }
}

export async function publishToSlack(
  account: SocialAccount,
  post: ScheduledPost,
): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  const text = post.content?.text?.trim() || '';
  const mediaUrls = (post.content?.mediaUrls ?? []).filter(Boolean);
  try {
    assertTextValidForPlatform('slack', text, undefined, { hasMedia: mediaUrls.length > 0 });
  } catch (error) {
    // error-reporting: log-only — a deterministic content refusal, rethrown as one so it is not retried
    throw new PreflightRejectionError(error instanceof Error ? error.message : String(error));
  }
  if (mediaUrls.length > SLACK_MAX_FILES) {
    throw new PreflightRejectionError(
      `A Slack message takes up to ${SLACK_MAX_FILES} files, and this post has ${mediaUrls.length}. Remove ${mediaUrls.length - SLACK_MAX_FILES}.`,
    );
  }
  if (!text && mediaUrls.length === 0) throw new PreflightRejectionError('A Slack post needs text, an image or a video.');

  const target = effectiveSlackChannel(account, post.platformMetadata, account.id);
  if (!target) throw new PreflightRejectionError(NO_SLACK_CHANNEL_MESSAGE);
  const token = slackTokenFor(account);
  const channel = target.id;

  if (mediaUrls.length === 0) {
    const res = await callSlack<{ ok: boolean; ts?: string }>('chat.postMessage', token, {
      channel,
      text: escapeSlackText(text),
    });
    const ts = res.ts ?? '';
    await rememberChannel(account, target);
    return { postId: encodeSlackPostId(channel, ts), publishedUrl: ts ? await permalinkFor(token, account, channel, ts) : undefined };
  }

  const media = await locateMedia(mediaUrls);
  const fileIds: string[] = [];
  for (const m of media) fileIds.push(await uploadOne(token, m));

  await callSlack('files.completeUploadExternal', token, {
    files: JSON.stringify(fileIds.map((id, i) => ({ id, title: media[i].fileName }))),
    channel_id: channel,
    ...(text ? { initial_comment: escapeSlackText(text) } : {}),
  });

  const ts = await findShareTs(token, fileIds[0], channel);
  await rememberChannel(account, target);
  return {
    postId: encodeSlackPostId(channel, ts, fileIds),
    publishedUrl: ts ? await permalinkFor(token, account, channel, ts) : undefined,
  };
}
