import { createHash } from 'crypto';
import { getAdminDb } from '@/lib/firebase-admin';
import { detectMediaTypeFromUrl } from '@/lib/media/media-types';
import { mediaUsageKey } from '@/lib/media/usage-key';
import { readVideoDetails } from '@/lib/media/video-details';
import { readYouTubeConfig, type YouTubePostConfig } from '@/lib/platforms/youtube/config';
import { fileIdOf, stateCollection, toDate, type FileState, type Prefill } from './store';

/**
 * The videos of a workspace, once per file: library videos and the videos in
 * its posts. Text and time come from what the composer handed over, else from
 * the library when it has a title, else from the newest post that carries it.
 */

type Json = Record<string, unknown>;

export interface VideoSource {
  fileId: string;
  url: string;
  fileName: string;
  durationSeconds: number | null;
  inLibrary: boolean;
  /** Networks of the posts that carry the file, YouTube left out. */
  alsoOn: string[];
  title: string;
  description: string;
  /** ISO 8601. */
  suggestedAt: string | null;
  /** Whether the time was saved with the video or is a post's. */
  suggestedFrom: 'video' | 'post' | null;
  /** Settings to start the review from: the composer's, or a YouTube draft's. */
  draftConfig: YouTubePostConfig | null;
  /** The channel the composer had it for. */
  forAccountId: string | null;
  /** Sent with "Post now": the review starts with "Now" chosen. */
  now: boolean;
  /** Changes when the text or the time does. Checked at approval. */
  version: string;
  /** A YouTube post already sends or sent the file. */
  onYouTube: boolean;
  addedAt: string | null;
}

export interface SourcePost {
  id: string;
  platform: string;
  status: string;
  accountId: string;
  text: string;
  mediaUrls: string[];
  scheduledFor: Date | null;
  createdAt: Date | null;
  config: YouTubePostConfig;
  /** A publish of it is running, or was cut off and may have gone through. */
  claimed: boolean;
}

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown): string => (typeof value === 'string' ? value : '');

/** What a post carries for this module. Everything else stays in Firestore. */
export const POST_FIELDS = ['platform', 'status', 'accountId', 'content', 'scheduledFor', 'createdAt', 'platformMetadata', 'publishClaims', 'deletedAt'];

export function readSourcePost(id: string, data: Json): SourcePost | null {
  if (data.deletedAt) return null;
  const content = isObject(data.content) ? data.content : {};
  const urls = Array.isArray(content.mediaUrls) ? content.mediaUrls.filter((u): u is string => typeof u === 'string' && !!u) : [];
  if (!urls.length) return null;
  const accountId = str(data.accountId);
  const platform = str(data.platform).toLowerCase();
  return {
    id,
    platform,
    status: str(data.status),
    accountId,
    text: str(content.text),
    mediaUrls: urls,
    scheduledFor: toDate(data.scheduledFor),
    createdAt: toDate(data.createdAt),
    config: platform === 'youtube' ? readYouTubeConfig(data.platformMetadata, accountId) : {},
    claimed: isObject(data.publishClaims) && Boolean(data.publishClaims.youtube),
  };
}

/**
 * Whether a YouTube post has sent its file, is about to, or may have. A failed
 * one that still holds its publish claim was cut off mid-upload, so nobody
 * knows; the file stays with that post.
 */
export function postHoldsFile(post: SourcePost): boolean {
  if (post.platform !== 'youtube') return false;
  return post.status === 'scheduled' || post.status === 'published' || post.status === 'pending_approval' || post.claimed;
}

/** The title a post's text gives: its first line, cut at a word within YouTube's 100 characters. */
export function titleFromText(text: string): string {
  const line = text.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  const chars = Array.from(line);
  if (chars.length <= 100) return line;
  const cut = chars.slice(0, 100).join('');
  const space = cut.lastIndexOf(' ');
  return (space > 40 ? cut.slice(0, space) : cut).trimEnd();
}

function fileNameOf(url: string): string {
  const path = mediaUsageKey(url);
  try {
    return decodeURIComponent(path).split('/').pop() || path;
  } catch {
    // error-reporting: log-only — a link that will not decode still names the file.
    return path.split('/').pop() || path;
  }
}

export function sourceVersion(source: Pick<VideoSource, 'title' | 'description' | 'suggestedAt'>): string {
  return createHash('sha256')
    .update(JSON.stringify([source.title, source.description, source.suggestedAt]))
    .digest('hex')
    .slice(0, 24);
}

const GONE_OUT = new Set(['published', 'failed']);

const newest = (a: SourcePost, b: SourcePost) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);

/** Group library videos and posts by file. Pure, so the rules above can be tested without a database. */
export function buildSources(workspaceId: string, media: { id: string; data: Json }[], posts: SourcePost[], prefills: ReadonlyMap<string, Prefill> = new Map()): VideoSource[] {
  const files = new Map<string, { media?: Json; posts: SourcePost[]; url: string }>();
  for (const { data } of media) {
    const url = str(data.url);
    if (data.type === 'video' && url) files.set(fileIdOf(workspaceId, url), { media: data, posts: [], url });
  }
  for (const post of posts) {
    for (const url of new Set(post.mediaUrls)) {
      const id = fileIdOf(workspaceId, url);
      const known = files.get(id);
      if (known) {
        if (!known.posts.includes(post)) known.posts.push(post);
      } else if (detectMediaTypeFromUrl(url) === 'video') {
        files.set(id, { posts: [post], url });
      }
    }
  }

  for (const [fileId, prefill] of prefills) {
    if (prefill.standalone && !files.has(fileId)) files.set(fileId, { posts: [], url: prefill.url });
  }

  return [...files.entries()].map(([fileId, file]) => {
    const written = prefills.get(fileId) ?? null;
    const details = readVideoDetails(file.media ?? {});
    const own = [...file.posts].sort(newest);
    const draft = own.find((p) => p.platform === 'youtube' && !postHoldsFile(p));
    const textPost = draft ?? own.find((p) => p.text.trim()) ?? null;
    const fromLibrary = Boolean(details.title) || !textPost;
    const title = written ? written.title : fromLibrary ? (details.title ?? '') : str(textPost?.config.title) || titleFromText(textPost?.text ?? '');
    const description = written ? written.description : fromLibrary ? (details.description ?? '') : str(textPost?.config.description) || (textPost?.text ?? '');
    // A post that already went out says nothing about when this should.
    const postTime = own.find((p) => p.scheduledFor && !GONE_OUT.has(p.status))?.scheduledFor?.toISOString() ?? null;
    const suggestedAt = written ? written.suggestedAt : (details.suggestedAt ?? postTime);
    const duration = file.media?.durationSeconds;
    return {
      fileId,
      url: file.url,
      fileName: str(file.media?.name) || fileNameOf(file.url),
      durationSeconds: typeof duration === 'number' && duration > 0 ? duration : null,
      inLibrary: Boolean(file.media),
      alsoOn: [...new Set(own.map((p) => p.platform).filter((p) => p && p !== 'youtube'))],
      title,
      description,
      suggestedAt,
      suggestedFrom: !suggestedAt ? null : !written && details.suggestedAt ? 'video' : 'post',
      draftConfig: written?.config ?? draft?.config ?? null,
      forAccountId: written?.accountId ?? null,
      now: written?.now === true,
      version: sourceVersion({ title, description, suggestedAt }),
      onYouTube: own.some(postHoldsFile),
      addedAt: (toDate(file.media?.uploadedAt) ?? own[own.length - 1]?.createdAt)?.toISOString() ?? null,
    };
  });
}

export async function readStates(workspaceId: string): Promise<Map<string, FileState>> {
  const snap = await stateCollection().where('workspaceId', '==', workspaceId).get();
  return new Map(snap.docs.map((doc) => [doc.id, doc.data() as FileState]));
}

export async function loadSources(workspaceId: string, readBefore?: Promise<Map<string, FileState>>): Promise<VideoSource[]> {
  const db = getAdminDb();
  const [states, media, posts] = await Promise.all([
    readBefore ?? readStates(workspaceId),
    db.collection('media').where('workspaceId', '==', workspaceId).where('type', '==', 'video').get(),
    db.collection('posts').where('workspaceId', '==', workspaceId).select(...POST_FIELDS).get(),
  ]);
  return buildSources(
    workspaceId,
    media.docs.map((doc) => ({ id: doc.id, data: doc.data() })),
    posts.docs.map((doc) => readSourcePost(doc.id, doc.data())).filter((p): p is SourcePost => p !== null),
    new Map([...states].flatMap(([fileId, state]) => (state.prefill ? [[fileId, state.prefill] as const] : []))),
  );
}
