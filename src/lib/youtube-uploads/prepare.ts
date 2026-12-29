import { getAdminDb } from '@/lib/firebase-admin';
import type { YouTubePostConfig } from '@/lib/platforms/youtube/config';
import { normalizeTagList } from '@/lib/platforms/youtube/tags';
import { loadChannel, type ReviewWorkspace } from './approver';
import { workspaceFilePath } from './freeze';
import { loadSources, POST_FIELDS, postHoldsFile, readSourcePost, titleFromText } from './sources';
import { fileIdOf, stateCollection, type FileState, type Prefill } from './store';

/**
 * The composer's YouTube version, handed to the YouTube page. It is not a post
 * and nothing is sent: the page lists the video with this text, and it goes up
 * once it is approved there. Handing the same file over again replaces the text.
 */

export interface PrepareInput {
  accountId: string;
  url: string;
  /** The post's text for YouTube. Title and description come from it when the settings have none. */
  text: string;
  config: Record<string, unknown>;
  /** ISO 8601, or null for "Post now". */
  at: string | null;
  /** The posts this version was written in, which go once it is handed over. */
  replaces: string[];
}

export type PrepareResult =
  | { ok: true; fileId: string }
  | { ok: false; code: 'channel_not_connected' | 'outside_library' | 'already_approved' | 'already_on_youtube' };

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/** The settings the page starts from. "AI-made or altered" stays behind: it is answered at the approval. */
function keptConfig(config: Record<string, unknown>): YouTubePostConfig {
  const tags = normalizeTagList(config.tags);
  const kept: YouTubePostConfig = {
    privacyStatus: text(config.privacyStatus),
    categoryId: text(config.categoryId),
    playlist: text(config.playlist),
    thumbnailUrl: text(config.thumbnailUrl),
    defaultAudioLanguage: text(config.defaultAudioLanguage),
    madeForKids: typeof config.madeForKids === 'boolean' ? config.madeForKids : undefined,
    tags: tags?.length ? tags : undefined,
  };
  return Object.fromEntries(Object.entries(kept).filter(([, value]) => value !== undefined)) as YouTubePostConfig;
}

export async function prepareVideo(workspace: ReviewWorkspace, input: PrepareInput): Promise<PrepareResult> {
  if (!(await loadChannel(workspace.id, input.accountId))) return { ok: false, code: 'channel_not_connected' };
  if (!workspaceFilePath(workspace.id, input.url)) return { ok: false, code: 'outside_library' };
  const fileId = fileIdOf(workspace.id, input.url);
  const replaced = new Set(input.replaces);
  const carried = (await loadSources(workspace.id)).find((s) => s.fileId === fileId);

  const db = getAdminDb();
  const ref = stateCollection().doc(fileId);
  return db.runTransaction(async (tx): Promise<PrepareResult> => {
    const current = (await tx.get(ref)).data() as FileState | undefined;
    if (current?.upload) return { ok: false, code: 'already_approved' };
    const posts = await tx.get(
      db.collection('posts').where('workspaceId', '==', workspace.id).where('platform', '==', 'youtube').select(...POST_FIELDS),
    );
    const sentAlready = posts.docs.some((doc) => {
      const post = readSourcePost(doc.id, doc.data());
      if (!post || !postHoldsFile(post) || !post.mediaUrls.some((url) => fileIdOf(workspace.id, url) === fileId)) return false;
      // The post being replaced only waited for a yes: nothing of it went out.
      return !(replaced.has(post.id) && post.status === 'pending_approval' && !post.claimed);
    });
    if (sentAlready || current?.mark === 'already_on_youtube') return { ok: false, code: 'already_on_youtube' };
    const prefill: Prefill = {
      accountId: input.accountId,
      url: input.url,
      title: text(input.config.title) ?? titleFromText(input.text),
      description: text(input.config.description) ?? input.text.trim(),
      suggestedAt: input.at,
      now: input.at === null,
      config: keptConfig(input.config),
      // A YouTube draft that carried the file goes with this, so it does not count.
      standalone: !carried || (!carried.inLibrary && carried.alsoOn.length === 0),
    };
    // Asked for again, so an earlier "Not for YouTube" no longer holds.
    tx.set(ref, { ...(current ?? {}), workspaceId: workspace.id, mark: null, prefill, updatedAt: new Date() });
    return { ok: true, fileId };
  });
}
