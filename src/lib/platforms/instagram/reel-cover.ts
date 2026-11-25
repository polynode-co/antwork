import { detectMediaTypeFromUrl } from '@/lib/media/media-types';
import { publishTypeFor } from '@/lib/platforms/common/media-specs';

/**
 * An Instagram Reel's `coverUrl` must be an image. The publisher sends it as
 * the container's `cover_url`, and Meta fetches it as the cover picture: given
 * a video there (an AI passed the Reel's own MP4, prd 2026-11-25, #3342),
 * Instagram fails the whole container with only "couldn't process this video",
 * every attempt. The composer's picker takes JPEG and PNG only, so this is the
 * MCP and API path.
 *
 * Read from the URL alone: a URL whose extension says nothing is left alone,
 * as it was before, and so is a GIF, which Instagram's docs do not rule out.
 */
export const REEL_COVER_FIX_HINT =
  'Set platform_options.coverUrl to a JPEG or PNG image, or remove it (coverUrl: null) so Instagram uses a frame of the video.';

export function instagramReelCoverProblem(post: {
  platform?: string | null;
  accountId?: string | null;
  platformMetadata?: unknown;
  id?: string | null;
}): Record<string, unknown> | null {
  if ((post.platform || '').toLowerCase() !== 'instagram' || !post.accountId) return null;
  const metadata = post.platformMetadata;
  if (!metadata || typeof metadata !== 'object') return null;
  const entry = (metadata as Record<string, unknown>)[post.accountId];
  if (!entry || typeof entry !== 'object') return null;
  const coverUrl = (entry as { coverUrl?: unknown }).coverUrl;
  if (typeof coverUrl !== 'string' || !coverUrl.trim()) return null;
  // A story carries no cover: the publisher does not send it.
  if (publishTypeFor(metadata, post.accountId) === 'story') return null;
  const kind = detectMediaTypeFromUrl(coverUrl.trim());
  if (kind !== 'video' && kind !== 'document') return null;
  return {
    error: 'unsupported_media',
    message: `Instagram: the Reel's cover (coverUrl) is a ${kind}, and Instagram takes only an image there. It refuses the Reel with "couldn't process this video".`,
    platform: 'instagram',
    postId: post.id ?? null,
    setting: 'coverUrl',
    coverUrl: coverUrl.trim(),
    howToFix: REEL_COVER_FIX_HINT,
  };
}
