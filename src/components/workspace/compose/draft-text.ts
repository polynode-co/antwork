import { foldHashtags } from '@/lib/posts/fold-hashtags'
import type { ScheduledPost } from '@/types/database'

/**
 * The text the composer edits for a saved post.
 *
 * The composer has one representation of a hashtag: `#tag` inline in the copy.
 * An MCP `create_post` can also store them apart, in `content.hashtags`, and no
 * text publisher reads that array (only YouTube, as video tags). So a draft
 * opened here showed its copy without them, and publishing it from here sent a
 * fresh post whose content was only what the composer held: the tags were gone
 * from the platform and from the stored post (e.g. a TikTok draft with
 * `hashtags=["a","b"]`).
 *
 * Folding them into the text makes them visible and editable, and the next save
 * writes `content` without the array, leaving the text as the only copy. A tag
 * the text already carries is not added twice, so reopening a draft that was
 * never saved in between, or one whose model wrote the tags in both places,
 * does not stack them. The matching rules live in `foldHashtags`, shared with
 * the publish route and mirrored by the agent service.
 */
export function composerTextOf(post: Pick<ScheduledPost, 'content'>): string {
  return foldHashtags(post.content?.text ?? '', post.content?.hashtags)
}
