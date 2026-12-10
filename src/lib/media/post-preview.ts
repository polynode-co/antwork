import { getMediaDurationsByUrl } from './media-durations';
import { isWorkspaceLibraryFile, previewUrlFor } from './preview-url';

/**
 * `previewUrl` and `durationSeconds` of a published Antwork post: a small JPEG
 * of its first library file (an image, or a frame of a video) on
 * `api.antwork.io` (`preview-url.ts`), and that video's length as the library
 * measured it at upload. The same fields a post read back from its network
 * carries (`fetchPlatformPosts`), so an AI can compare the two.
 *
 * Published posts only, the ones an AI compares a new file against. A file
 * that is not this workspace's library file has neither.
 */
export async function publishedPostPreview(
  workspaceId: string,
  data: { status?: unknown; content?: unknown },
): Promise<{ previewUrl?: string; durationSeconds?: number }> {
  if (data.status !== 'published') return {};
  const content = (data.content && typeof data.content === 'object' ? data.content : {}) as { mediaUrls?: unknown };
  const urls = Array.isArray(content.mediaUrls) ? content.mediaUrls : [];
  const first = urls.find((u): u is string => typeof u === 'string' && isWorkspaceLibraryFile(u, workspaceId));
  if (!first) return {};
  const previewUrl = previewUrlFor(workspaceId, first);
  const duration = (await getMediaDurationsByUrl(workspaceId, [first])).get(first);
  return {
    ...(previewUrl ? { previewUrl } : {}),
    ...(duration ? { durationSeconds: Math.max(1, Math.round(duration)) } : {}),
  };
}
