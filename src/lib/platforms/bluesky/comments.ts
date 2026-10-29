import type { SocialAccount } from '@/types/database';
import { CommentsPlatformError, kindForStatus, type Comment, type CommentPage, type CommentsAdapter } from '@/lib/comments/types';
import { nestOneLevel } from '@/lib/comments/tree';
import { BLUESKY_PUBLIC_APPVIEW, isSessionDead, resolveHandle, xrpc } from './api';
import { buildFacets } from './facets';
import { decodePostId, encodePostId, postWebUrl, type StrongRef } from './post-uri';
import { pdsUrlFor, withBlueskySession } from './token';

/**
 * Replies to a post: `app.bsky.feed.getPostThread` on the public AppView (no
 * session, anyone can read a thread), and a reply is
 * `com.atproto.repo.createRecord` with `reply: {root, parent}` on the
 * account's PDS. The app password covers both.
 *
 * A comment id is `<at-uri>|<cid>`, the same encoding as the stored post id
 * (`post-uri.ts`): a reply needs the parent's strong ref.
 */

/** How deep the thread is read. Deeper replies are rare and are flattened anyway. */
const THREAD_DEPTH = 6;

interface PostView {
  uri: string;
  cid: string;
  author?: { did?: string; handle?: string; displayName?: string; avatar?: string };
  record?: { text?: string; createdAt?: string; reply?: { root?: StrongRef; parent?: StrongRef } };
  likeCount?: number;
  indexedAt?: string;
}

interface ThreadNode {
  $type?: string;
  post?: PostView;
  replies?: ThreadNode[];
}

function toComment(post: PostView, parentId: string | null, ownDid: string): Comment {
  const handle = post.author?.handle;
  return {
    id: encodePostId({ uri: post.uri, cid: post.cid }),
    parentId,
    author: {
      name: post.author?.displayName || handle || '',
      handle: handle ? `@${handle}` : null,
      avatarUrl: post.author?.avatar ?? null,
    },
    text: post.record?.text ?? '',
    createdAt: post.record?.createdAt ?? post.indexedAt ?? null,
    likeCount: post.likeCount ?? 0,
    canReply: true,
    url: postWebUrl(handle, post.uri),
    isOwn: post.author?.did === ownDid,
  };
}

function asPlatformError(error: unknown): never {
  if (error && typeof error === 'object' && typeof (error as { status?: unknown }).status === 'number') {
    const e = error as { status: number; code?: string; message: string };
    const kind = isSessionDead(error) ? 'auth' : e.code === 'NotFound' ? 'not_found' : kindForStatus(e.status);
    throw new CommentsPlatformError('bluesky', kind, e.status, e.message);
  }
  throw error;
}

/** Every reply in the thread, flat, each with the id of the post it answers. */
function flatten(node: ThreadNode, parentId: string, ownDid: string, out: Comment[]): Comment[] {
  for (const child of node.replies ?? []) {
    // Blocked and deleted replies come back as other view types with no post.
    if (!child.post?.uri || !child.post.cid) continue;
    const comment = toComment(child.post, parentId, ownDid);
    out.push(comment);
    flatten(child, comment.id, ownDid, out);
  }
  return out;
}

async function readThread(uri: string): Promise<ThreadNode> {
  try {
    const res = await xrpc<{ thread?: ThreadNode }>(BLUESKY_PUBLIC_APPVIEW, 'app.bsky.feed.getPostThread', {
      params: { uri, depth: String(THREAD_DEPTH), parentHeight: '0' },
    });
    return res.thread ?? {};
  } catch (error) {
    // error-reporting: log-only — the AppView's refusal becomes a comments refusal the service counts
    asPlatformError(error);
  }
}

async function listComments(account: SocialAccount, platformPostId: string): Promise<CommentPage> {
  const { uri } = decodePostId(platformPostId);
  const thread = await readThread(uri);
  const rootId = thread.post ? encodePostId({ uri: thread.post.uri, cid: thread.post.cid }) : platformPostId;
  const flat = flatten(thread, rootId, account.accountId, []);
  return { comments: nestOneLevel(flat, rootId), nextCursor: null };
}

/** A post's strong ref; the cid is read from the AppView when the id lacks one. */
async function strongRef(id: string): Promise<StrongRef> {
  const { uri, cid } = decodePostId(id);
  if (cid) return { uri, cid };
  const thread = await readThread(uri);
  if (!thread.post?.cid) throw new CommentsPlatformError('bluesky', 'not_found', 404, `no post at ${uri}`);
  return { uri, cid: thread.post.cid };
}

async function replyToComment(
  account: SocialAccount,
  platformPostId: string,
  commentId: string | null,
  text: string,
): Promise<Comment> {
  const root = await strongRef(platformPostId);
  const parent = commentId ? await strongRef(commentId) : root;
  const facets = await buildFacets(text, resolveHandle);
  const createdAt = new Date().toISOString();
  const record = {
    $type: 'app.bsky.feed.post',
    text,
    createdAt,
    reply: { root, parent },
    ...(facets.length ? { facets } : {}),
  };

  let created: StrongRef;
  try {
    created = await withBlueskySession(account, (token) =>
      xrpc<StrongRef>(pdsUrlFor(account), 'com.atproto.repo.createRecord', {
        token,
        json: { repo: account.accountId, collection: 'app.bsky.feed.post', record },
      }),
    );
  } catch (error) {
    // error-reporting: log-only — the PDS's refusal becomes a comments refusal the service counts
    asPlatformError(error);
  }

  return toComment(
    {
      uri: created.uri,
      cid: created.cid,
      author: { did: account.accountId, handle: account.accountHandle, displayName: account.accountName, avatar: account.profileImageUrl },
      record: { text, createdAt },
      likeCount: 0,
    },
    commentId ?? encodePostId(root),
    account.accountId,
  );
}

export const blueskyComments: CommentsAdapter = { listComments, replyToComment };
