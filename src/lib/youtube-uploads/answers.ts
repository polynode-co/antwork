import { YOUTUBE_CATEGORIES } from '@/lib/platforms/youtube/categories';
import { normalizeTagList, youtubeTagsProblem } from '@/lib/platforms/youtube/tags';
import type { YouTubePostConfig } from '@/lib/platforms/youtube/config';
import type { UploadAnswers } from './types';

/**
 * The reviewer's answers, checked. Client-safe: the page marks the same field
 * the server would refuse. YouTube takes 100 characters of title and 5000
 * bytes of description.
 */

export const TITLE_MAX = 100;
export const DESCRIPTION_MAX = 5000;

export type AnswerField = 'accountId' | 'title' | 'description' | 'privacyStatus' | 'madeForKids' | 'containsSyntheticMedia' | 'at' | 'categoryId' | 'playlist' | 'tags' | 'thumbnailUrl';

const PRIVACY = ['public', 'unlisted', 'private'];

export const descriptionBytes = (text: string) => new TextEncoder().encode(text).length;

export function titleProblem(title: string): 'missing' | 'too_long' | null {
  const length = Array.from(title.trim()).length;
  return length === 0 ? 'missing' : length > TITLE_MAX ? 'too_long' : null;
}

/** YouTube takes every character but these two. Swapped here, so what is stored is what goes up. */
const safe = (text: string) => text.trim().replace(/</g, '‹').replace(/>/g, '›');

export type AnswersResult = { ok: true; answers: UploadAnswers } | { ok: false; field: AnswerField };

/**
 * Every answer has to be there. A missing "made for kids" or "AI-made or
 * altered" is refused, never filled in: they are statements to YouTube.
 */
export function parseAnswers(body: Record<string, unknown>): AnswersResult {
  const no = (field: AnswerField): AnswersResult => ({ ok: false, field });
  const { accountId, title, description, privacyStatus, madeForKids, containsSyntheticMedia, at } = body;
  if (typeof accountId !== 'string' || !accountId) return no('accountId');
  if (typeof title !== 'string' || titleProblem(title)) return no('title');
  if (typeof description !== 'string' || descriptionBytes(safe(description)) > DESCRIPTION_MAX) return no('description');
  if (typeof privacyStatus !== 'string' || !PRIVACY.includes(privacyStatus)) return no('privacyStatus');
  if (typeof madeForKids !== 'boolean') return no('madeForKids');
  if (typeof containsSyntheticMedia !== 'boolean') return no('containsSyntheticMedia');
  if (at !== null && (typeof at !== 'string' || Number.isNaN(Date.parse(at)))) return no('at');

  const answers: UploadAnswers = {
    accountId,
    title: safe(title),
    description: safe(description),
    privacyStatus: privacyStatus as UploadAnswers['privacyStatus'],
    madeForKids,
    containsSyntheticMedia,
    at: at === null ? null : new Date(at as string).toISOString(),
  };
  if (body.categoryId !== undefined) {
    if (!YOUTUBE_CATEGORIES.some((c) => c.id === body.categoryId)) return no('categoryId');
    answers.categoryId = body.categoryId as string;
  }
  if (body.playlist !== undefined && body.playlist !== null && body.playlist !== '') {
    if (typeof body.playlist !== 'string' || body.playlist.trim().length > 150) return no('playlist');
    if (body.playlist.trim()) answers.playlist = body.playlist.trim();
  }
  if (body.tags !== undefined) {
    const tags = normalizeTagList(body.tags);
    if (!tags || youtubeTagsProblem(tags)) return no('tags');
    if (tags.length) answers.tags = tags;
  }
  if (body.thumbnailUrl !== undefined && body.thumbnailUrl !== null) {
    if (typeof body.thumbnailUrl !== 'string' || !body.thumbnailUrl) return no('thumbnailUrl');
    answers.thumbnailUrl = body.thumbnailUrl;
  }
  return { ok: true, answers };
}

/**
 * The settings the publisher reads. `carried` are the ones the page has no
 * field for (captions, language), handed over by the composer.
 */
export function configFor(answers: UploadAnswers, carried: YouTubePostConfig = {}): YouTubePostConfig {
  return {
    ...(carried.captions?.length ? { captions: carried.captions } : {}),
    ...(carried.defaultAudioLanguage ? { defaultAudioLanguage: carried.defaultAudioLanguage } : {}),
    // The text goes up as approved: no #Shorts added to it. YouTube decides from the video's shape and length.
    shorts: false,
    title: answers.title,
    description: answers.description,
    privacyStatus: answers.privacyStatus,
    madeForKids: answers.madeForKids,
    containsSyntheticMedia: answers.containsSyntheticMedia,
    ...(answers.categoryId ? { categoryId: answers.categoryId } : {}),
    ...(answers.playlist ? { playlist: answers.playlist } : {}),
    ...(answers.tags ? { tags: answers.tags } : {}),
  };
}
