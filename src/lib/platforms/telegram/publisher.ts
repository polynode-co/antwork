import sharp from 'sharp';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import {
  MEDIA_DELETED_MESSAGE,
  MEDIA_NOT_IN_LIBRARY_MESSAGE,
  PreflightRejectionError,
} from '../common/error-parser';
import { extractFirebaseStorageUrl, isPathMediaType, resolveMediaContentType } from '../common/media-specs';
import { assertTextValidForPlatform } from '../common/text-validations';
import { TelegramApiError, callTelegram, encodeMessageIds, telegramPostUrl, type TelegramMessage } from './api';

/**
 * Publish one post to a Telegram channel or group, through Antwork's bot.
 *
 *   no media     `sendMessage`, plain text (no parse_mode), up to 4096 chars
 *   one file     `sendPhoto` / `sendVideo` with the text as caption
 *   2-10 files   `sendMediaGroup`, an album, the caption on the first item
 *
 * A caption takes 1024 characters. A longer text with media is refused before
 * anything is sent rather than split into a caption and a second message: the
 * same limit is enforced at draft and dispatch (`captionLimits`).
 *
 * Files go up as multipart from the workspace's storage. Sent by URL, Telegram
 * fetches photos up to 5 MB and other files up to 20 MB; uploaded, it takes 10
 * MB photos and 50 MB videos.
 */

export const TELEGRAM_MAX_MEDIA = 10;
export const TELEGRAM_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
export { TELEGRAM_VIDEO_MAX_BYTES } from '../common/media-file-rules';
import { TELEGRAM_VIDEO_MAX_BYTES } from '../common/media-file-rules';
/** sendPhoto: width + height at most 10000, and a side ratio at most 20. */
const PHOTO_MAX_SIDE_SUM = 10_000;
const UPLOAD_TIMEOUT_MS = 120_000;

interface LoadedMedia {
  kind: 'photo' | 'video';
  buffer: Buffer;
  contentType: string;
  fileName: string;
}

/** Read the post's media out of the workspace's storage. */
async function loadMedia(mediaUrls: string[]): Promise<LoadedMedia[]> {
  const bucket = getAdminStorage().bucket();
  const loaded: LoadedMedia[] = [];
  for (const mediaUrl of mediaUrls) {
    const storageUrl = extractFirebaseStorageUrl(mediaUrl);
    const pathMatch = storageUrl?.match(/\/o\/(.+?)\?/);
    if (!pathMatch?.[1]) throw new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE);
    const path = decodeURIComponent(pathMatch[1]);
    const fileName = path.split('/').pop() || 'file';
    const isVideo = isPathMediaType(path, 'video');
    const isImage = isPathMediaType(path, 'image');
    if (!isVideo && !isImage) {
      throw new PreflightRejectionError(`Telegram takes photos (JPEG, PNG, WebP) and MP4 videos, not this file: ${fileName}.`);
    }
    const file = bucket.file(path);
    const [exists] = await file.exists();
    if (!exists) throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);
    const [buffer] = await file.download();
    const [metadata] = await file.getMetadata();
    loaded.push({
      kind: isVideo ? 'video' : 'photo',
      buffer,
      contentType: resolveMediaContentType(metadata.contentType, path.split('.').pop(), isVideo),
      fileName,
    });
  }
  return loaded;
}

/**
 * A photo `sendPhoto` takes: JPEG or PNG, within 10 MB and 10000px of width
 * plus height. WebP and anything oversized is re-encoded as JPEG.
 */
export async function preparePhoto(photo: LoadedMedia): Promise<LoadedMedia> {
  const meta = await sharp(photo.buffer).metadata();
  const sideSum = (meta.width ?? 0) + (meta.height ?? 0);
  const passthrough =
    (photo.contentType === 'image/jpeg' || photo.contentType === 'image/png') &&
    photo.buffer.length <= TELEGRAM_PHOTO_MAX_BYTES &&
    sideSum <= PHOTO_MAX_SIDE_SUM;
  if (passthrough) return photo;

  const maxSide = 4096;
  const buffer = await sharp(photo.buffer)
    .rotate()
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
  if (buffer.length > TELEGRAM_PHOTO_MAX_BYTES) {
    throw new PreflightRejectionError('Telegram takes photos up to 10 MB and this one could not be made that small. Use a smaller image.');
  }
  return { ...photo, buffer, contentType: 'image/jpeg', fileName: photo.fileName.replace(/\.[^.]+$/, '') + '.jpg' };
}

/** The account follows its group to the supergroup id Telegram moved it to. */
async function rememberMigratedChat(account: SocialAccount, newId: string): Promise<void> {
  if (!account.id) return;
  try {
    await getAdminDb().collection('social_accounts').doc(account.id).update({ accountId: newId });
  } catch (error) {
    // error-reporting: log-only — the post went out; the nightly health check
    // moves the account to the new id as well
    console.warn(`[telegram] could not store the upgraded group id for ${account.id}:`, error);
  }
}

function attach(form: FormData, field: string, media: LoadedMedia) {
  form.append(field, new Blob([new Uint8Array(media.buffer)], { type: media.contentType }), media.fileName);
}

export async function publishToTelegram(
  account: SocialAccount,
  post: ScheduledPost,
): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  const text = post.content?.text?.trim() || '';
  const mediaUrls = (post.content?.mediaUrls ?? []).filter(Boolean);
  const hasMedia = mediaUrls.length > 0;
  // Over the caption limit with media, over 4096 without: refused, never split.
  try {
    assertTextValidForPlatform('telegram', text, undefined, { hasMedia });
  } catch (error) {
    // error-reporting: log-only — a deterministic content refusal, rethrown
    // as one so it is not retried
    throw new PreflightRejectionError(error instanceof Error ? error.message : String(error));
  }
  if (mediaUrls.length > TELEGRAM_MAX_MEDIA) {
    throw new PreflightRejectionError(
      `Telegram albums take up to ${TELEGRAM_MAX_MEDIA} photos or videos, and this post has ${mediaUrls.length}. Remove ${mediaUrls.length - TELEGRAM_MAX_MEDIA}.`,
    );
  }
  if (!text && !hasMedia) throw new PreflightRejectionError('A Telegram post needs text, a photo or a video.');

  const media = hasMedia
    ? await Promise.all((await loadMedia(mediaUrls)).map(async (m) => (m.kind === 'photo' ? preparePhoto(m) : m)))
    : [];
  for (const m of media) {
    if (m.kind === 'video' && m.buffer.length > TELEGRAM_VIDEO_MAX_BYTES) {
      throw new PreflightRejectionError('Telegram bots can send videos up to 50 MB. Use a shorter or smaller video.');
    }
  }

  const send = async (chatId: string): Promise<TelegramMessage[]> => {
    if (!media.length) return [await callTelegram<TelegramMessage>('sendMessage', { chat_id: chatId, text })];
    const form = new FormData();
    form.append('chat_id', chatId);
    if (media.length === 1) {
      const [only] = media;
      attach(form, only.kind, only);
      if (text) form.append('caption', text);
      if (only.kind === 'video') form.append('supports_streaming', 'true');
      const method = only.kind === 'photo' ? 'sendPhoto' : 'sendVideo';
      return [await callTelegram<TelegramMessage>(method, form, { timeoutMs: UPLOAD_TIMEOUT_MS })];
    }
    const items = media.map((m, i) => {
      attach(form, `file${i}`, m);
      return {
        type: m.kind,
        media: `attach://file${i}`,
        ...(i === 0 && text ? { caption: text } : {}),
        ...(m.kind === 'video' ? { supports_streaming: true } : {}),
      };
    });
    form.append('media', JSON.stringify(items));
    return callTelegram<TelegramMessage[]>('sendMediaGroup', form, { timeoutMs: UPLOAD_TIMEOUT_MS });
  };

  let messages: TelegramMessage[];
  let target = account;
  try {
    messages = await send(account.accountId);
  } catch (error) {
    // error-reporting: log-only — a group Telegram upgraded to a supergroup
    // answers 400 with its new id: send there and keep the account on it.
    // Every other failure rethrows to the publish route, which classifies it.
    if (!(error instanceof TelegramApiError) || !error.migrateToChatId) throw error;
    const newId = String(error.migrateToChatId);
    messages = await send(newId);
    target = { ...account, accountId: newId };
    await rememberMigratedChat(account, newId);
  }

  const postId = encodeMessageIds(messages.map((m) => m.message_id));
  return { postId, publishedUrl: telegramPostUrl(target, postId) };
}
