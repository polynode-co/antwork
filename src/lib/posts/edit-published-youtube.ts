/**
 * The YouTube part of `editPublishedPost`: change a video that is already on
 * the channel (#2766). Title, description, tags and spoken language
 * (`videos.update`, tags and language #2947), caption tracks
 * (`captions.insert`) and the playlist (`playlistItems.insert`), through
 * `youtube/manage.ts`.
 *
 * Gated on `youtube.force-ssl`, a sensitive scope asked only where
 * `youtube-scopes.ts` says so: a channel whose owner is not asked for it answers
 * `youtube_manage_unavailable`, naming YouTube Studio; a token without it
 * (connected before the owner was asked) answers `reconnect_required`.
 *
 * YouTube is changed first. The snippet change (title, description, tags,
 * language) goes first and alone
 * decides a refusal; captions and the playlist after it, each reported in
 * `notApplied` when YouTube refused it and something else already changed.
 * When nothing changed, the first refusal is the answer.
 */

import { FieldPath, Timestamp, type DocumentReference } from 'firebase-admin/firestore';
import type { SocialAccount } from '@/types/database';
import { validateTextForPlatform } from '@/lib/platforms/common/text-validations';
import { isLanguageCode, normalizeCaptions, type YouTubeCaptionInput } from '@/lib/platforms/youtube/captions';
import { readYouTubeConfig } from '@/lib/platforms/youtube/config';
import { normalizeTagList, YOUTUBE_TAGS_MAX_LENGTH, youtubeTagsProblem } from '@/lib/platforms/youtube/tags';
import {
  addYouTubeVideoToPlaylist,
  updateYouTubeVideoSnippet,
  uploadYouTubeCaption,
  YOUTUBE_TITLE_MAX,
  PLAYLIST_NAME_MAX,
  YouTubeScopeMissingError,
} from '@/lib/platforms/youtube/manage';
import { YOUTUBE_REPLY_SCOPES, youtubeForceSslRequestedFor } from '@/lib/socials/youtube-scopes';
import type { LiveEditRefusal } from './edit-published-post';

type Json = Record<string, unknown>;

/** What a caller may change on a live YouTube video. */
export interface YouTubeLiveChange {
  title?: string;
  description?: string;
  /** The video's tags, a list (or one comma-separated string); replaces the current ones. */
  tags?: unknown;
  /** The spoken language, a BCP-47 code. */
  defaultAudioLanguage?: string;
  captions?: unknown;
  playlist?: string;
}

/** The keys of `YouTubeLiveChange`, for the routes that take them from `platformOptions`. */
export const YOUTUBE_LIVE_KEYS = ['title', 'description', 'tags', 'defaultAudioLanguage', 'captions', 'playlist'] as const;

/**
 * A published YouTube post's `platformOptions`, when every key is one that can
 * change on the live video: the change to make. Null for any other platform,
 * no options, or a key that cannot change live (the caller refuses as before).
 */
export function youtubeLiveChangeFrom(post: Record<string, unknown>, options: unknown): YouTubeLiveChange | null {
  if (post.platform !== 'youtube') return null;
  if (!options || typeof options !== 'object' || Array.isArray(options)) return null;
  const entries = Object.entries(options as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== null);
  if (!entries.length) return null;
  if (!entries.every(([k]) => (YOUTUBE_LIVE_KEYS as readonly string[]).includes(k))) return null;
  return Object.fromEntries(entries) as YouTubeLiveChange;
}

export interface YouTubeLiveResult {
  /** What changed: `title`, `description`, `tags`, `defaultAudioLanguage`, `captions`, `playlist`. */
  changed: string[];
  title?: string;
  tags?: string[];
  defaultAudioLanguage?: string;
  captionsAdded?: Array<{ language: string; name?: string }>;
  playlist?: { playlistId: string; title: string; created: boolean };
  /** What YouTube refused after something else had changed. */
  notApplied?: Array<{ change: string; message: string }>;
}

const studioUrl = (videoId: string) => `https://studio.youtube.com/video/${encodeURIComponent(videoId)}/edit`;

function refusalFor(error: unknown): LiveEditRefusal {
  if (error instanceof YouTubeScopeMissingError) {
    return { kind: 'reconnect_required', platform: 'youtube', scopes: [...YOUTUBE_REPLY_SCOPES] };
  }
  return { kind: 'platform_error', platform: 'youtube', message: (error instanceof Error ? error.message : String(error)).slice(0, 500) };
}

export async function editPublishedYouTube(input: {
  post: Json;
  postRef: DocumentReference;
  account: SocialAccount;
  ownerId: string | undefined;
  videoId: string;
  text: string | undefined;
  change: YouTubeLiveChange;
  actorId: string;
}): Promise<{ ok: true; editedAt: string; result: YouTubeLiveResult } | { ok: false; refusal: LiveEditRefusal }> {
  const { post, postRef, account, videoId, change, actorId } = input;

  // What was asked, checked before YouTube is called.
  const title = typeof change.title === 'string' ? change.title.trim() : undefined;
  const description =
    typeof change.description === 'string' ? change.description.trim() : typeof input.text === 'string' ? input.text.trim() : undefined;
  const playlist = typeof change.playlist === 'string' ? change.playlist.trim() : undefined;
  let captions: YouTubeCaptionInput[] = [];
  if (change.captions !== undefined && change.captions !== null) {
    const normalized = normalizeCaptions(change.captions);
    if ('problem' in normalized) return { ok: false, refusal: { kind: 'invalid_change', message: normalized.problem } };
    captions = normalized.captions;
  }
  if (title !== undefined && !title) return { ok: false, refusal: { kind: 'invalid_change', message: 'The title is empty.' } };
  if (title && [...title].length > YOUTUBE_TITLE_MAX) {
    return { ok: false, refusal: { kind: 'invalid_change', message: `The title is ${[...title].length} characters; YouTube allows ${YOUTUBE_TITLE_MAX}.` } };
  }
  if (title && /[<>]/.test(title)) return { ok: false, refusal: { kind: 'invalid_change', message: 'A YouTube title cannot contain < or >.' } };
  if (description !== undefined) {
    if (!description) return { ok: false, refusal: { kind: 'invalid_text', message: 'The new description is empty.' } };
    const validation = validateTextForPlatform('youtube', description, undefined, { hasMedia: true });
    if (!validation.valid) {
      return { ok: false, refusal: { kind: 'invalid_text', message: validation.error || 'The description is over the YouTube limit.' } };
    }
  }
  if (playlist !== undefined && (!playlist || [...playlist].length > PLAYLIST_NAME_MAX)) {
    return { ok: false, refusal: { kind: 'invalid_change', message: `playlist must be a playlist id or a name of at most ${PLAYLIST_NAME_MAX} characters.` } };
  }
  let tags: string[] | undefined;
  if (change.tags !== undefined && change.tags !== null) {
    const list = normalizeTagList(change.tags);
    if (!list) return { ok: false, refusal: { kind: 'invalid_change', message: 'tags must be a list of strings.' } };
    const problem = youtubeTagsProblem(list, YOUTUBE_TAGS_MAX_LENGTH);
    if (problem?.code === 'angle_brackets') return { ok: false, refusal: { kind: 'invalid_change', message: 'YouTube tags cannot contain < or >.' } };
    if (problem?.code === 'too_long') {
      return { ok: false, refusal: { kind: 'invalid_change', message: `The tags come to ${problem.length} characters as YouTube counts them; the limit is ${problem.max}.` } };
    }
    tags = list;
  }
  const language = typeof change.defaultAudioLanguage === 'string' ? change.defaultAudioLanguage.trim() : undefined;
  if (language !== undefined && !isLanguageCode(language)) {
    return { ok: false, refusal: { kind: 'invalid_change', message: 'defaultAudioLanguage must be a language code such as "en", "es" or "pt-BR".' } };
  }
  const snippetChange = title !== undefined || description !== undefined || tags !== undefined || language !== undefined;
  if (!snippetChange && !captions.length && playlist === undefined) {
    return {
      ok: false,
      refusal: { kind: 'invalid_change', message: 'Nothing to change: give a title, a description, tags, defaultAudioLanguage, captions or a playlist.' },
    };
  }

  if (!youtubeForceSslRequestedFor(input.ownerId)) {
    return { ok: false, refusal: { kind: 'youtube_manage_unavailable', studioUrl: studioUrl(videoId) } };
  }

  const result: YouTubeLiveResult = { changed: [] };
  const notApplied: Array<{ change: string; message: string }> = [];
  let firstRefusal: LiveEditRefusal | null = null;
  const docUpdates: Array<[string | FieldPath, unknown]> = [];
  const accountId = typeof post.accountId === 'string' ? post.accountId : account.id;
  const config = readYouTubeConfig(post.platformMetadata, accountId);

  if (snippetChange) {
    try {
      const done = await updateYouTubeVideoSnippet(account, videoId, {
        ...(title !== undefined ? { title } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(tags !== undefined ? { tags } : {}),
        ...(language !== undefined ? { defaultAudioLanguage: language } : {}),
      });
      if (tags !== undefined) {
        result.changed.push('tags');
        result.tags = done.tags;
        docUpdates.push([new FieldPath('platformMetadata', accountId, 'tags'), done.tags.length ? done.tags : null]);
      }
      if (language !== undefined) {
        result.changed.push('defaultAudioLanguage');
        result.defaultAudioLanguage = language;
        docUpdates.push([new FieldPath('platformMetadata', accountId, 'defaultAudioLanguage'), language]);
      }
      if (title !== undefined) {
        result.changed.push('title');
        result.title = done.title;
        docUpdates.push([new FieldPath('platformMetadata', accountId, 'title'), done.title]);
      }
      if (description !== undefined) {
        result.changed.push('description');
        docUpdates.push(['content.text', description]);
        if (config.description) docUpdates.push([new FieldPath('platformMetadata', accountId, 'description'), description]);
      }
    } catch (error) {
      // error-reporting: log-only — YouTube refused the change (scope, quota, its own validation): a product outcome
      // returned with YouTube's words, and nothing else is tried.
      console.warn('[live-edit] YouTube refused the snippet change:', error instanceof Error ? error.message : error);
      return { ok: false, refusal: refusalFor(error) };
    }
  }

  for (const caption of captions) {
    try {
      await uploadYouTubeCaption(account, videoId, caption);
      (result.captionsAdded ??= []).push({ language: caption.language, ...(caption.name ? { name: caption.name } : {}) });
    } catch (error) {
      // error-reporting: log-only — YouTube refused the track; reported in the answer
      firstRefusal ??= refusalFor(error);
      notApplied.push({ change: `captions:${caption.language}`, message: error instanceof Error ? error.message.slice(0, 300) : String(error) });
    }
  }
  if (result.captionsAdded?.length) result.changed.push('captions');

  if (playlist !== undefined) {
    try {
      const privacy = typeof config.privacyStatus === 'string' ? config.privacyStatus : undefined;
      result.playlist = await addYouTubeVideoToPlaylist(account, videoId, playlist, { privacyStatus: privacy });
      result.changed.push('playlist');
      docUpdates.push([new FieldPath('platformMetadata', accountId, 'playlist'), result.playlist.playlistId]);
    } catch (error) {
      // error-reporting: log-only — YouTube refused the playlist; reported in the answer
      firstRefusal ??= refusalFor(error);
      notApplied.push({ change: 'playlist', message: error instanceof Error ? error.message.slice(0, 300) : String(error) });
    }
  }

  if (!result.changed.length) return { ok: false, refusal: firstRefusal ?? { kind: 'invalid_change', message: 'Nothing changed.' } };
  if (notApplied.length) result.notApplied = notApplied;

  const now = Timestamp.now();
  const pairs: Array<[string | FieldPath, unknown]> = [
    ...docUpdates,
    ['editedAt', now],
    ['editedBy', actorId],
    ['updatedAt', now],
    ['updatedBy', actorId],
  ];
  // The variadic form: a FieldPath keeps an account id with any character a single segment.
  const [[field, value], ...more] = pairs;
  await postRef.update(field, value, ...more.flat());
  return { ok: true, editedAt: now.toDate().toISOString(), result };
}
