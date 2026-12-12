import { YOUTUBE_NOT_ON_API_MESSAGE } from '@/lib/posts/posting-guards';
import { apiError } from './errors';

/**
 * YouTube is not on the public REST API: no upload, post, reply or YouTube
 * data. Every YouTube upload, post and reply is approved by the channel owner
 * in Antwork or their AI conversation (`platforms/youtube/consent.ts`).
 * One literal `apiError`, so `api-docs-sync.test.ts` reads the code.
 */
export function youtubeOffApi(headers?: Record<string, string>) {
  return apiError(403, 'permission_error', 'youtube_not_available_via_api', YOUTUBE_NOT_ON_API_MESSAGE, undefined, headers);
}

export const isYouTubePlatform = (platform: unknown): boolean => String(platform ?? '').toLowerCase() === 'youtube';
