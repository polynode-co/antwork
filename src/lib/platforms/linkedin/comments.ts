import type { SocialAccount } from '@/types/database';
import { CommentsPlatformError, kindForStatus, type Comment, type CommentPage, type CommentsAdapter } from '@/lib/comments/types';
import { ensureValidToken } from '../common/token-utils';
import { LINKEDIN_API_VERSION } from './api-version';
import { refreshLinkedInToken } from './token';

/**
 * Comments on a company page's post: the Social Actions API,
 * `rest/socialActions/{urn}/comments`, acting as the organization.
 *
 * Company pages only. `r_organization_social_feed` and
 * `w_organization_social_feed` are already in the connect request (they were
 * kept when commenting was removed on 2026-10-15, so nobody would have to
 * reconnect). A personal profile can reply but LinkedIn does not let a new app
 * read its comments, so the registry marks personal accounts unsupported. The
 * first comment (`comments/first-comment.ts`) still writes on a member's own
 * post, as the member (`w_member_social_feed`): `commentActor`.
 *
 * LinkedIn returns the commenter as a URN only. Names of members are not
 * shared with apps, so a member's comment has an empty `author.name` and the
 * panel words it ("LinkedIn member"); the page's own comments carry its name.
 *
 * Template: the 2026-06 commenter (`git show c50c361b`).
 */

const API = 'https://api.linkedin.com/rest/socialActions';
/** Top-level comments whose replies are read, per page: one call each. */
const MAX_THREADS_EXPANDED = 10;

interface LinkedInComment {
  $URN?: string;
  commentUrn?: string;
  id?: string;
  actor?: string;
  message?: { text?: string };
  created?: { time?: number };
  parentComment?: string;
  likesSummary?: { totalLikes?: number };
  commentsSummary?: { totalFirstLevelComments?: number; aggregatedTotalComments?: number };
}

interface CommentsResponse {
  elements?: LinkedInComment[];
  paging?: { start?: number; count?: number; total?: number };
}

/** The organization URN the page acts as. */
export function organizationActor(account: SocialAccount): string {
  const id = String(account.accountId);
  return id.startsWith('urn:li:') ? id : `urn:li:organization:${id}`;
}

/** Who a comment is written as: the member on a personal profile, the organization on a page. */
export function commentActor(account: SocialAccount): string {
  const id = String(account.accountId);
  if (id.startsWith('urn:li:')) return id;
  return account.accountType === 'organization' ? `urn:li:organization:${id}` : `urn:li:person:${id}`;
}

/** The object a comment hangs on: `urn:li:comment:(<object>,<id>)` → `<object>`. */
export function commentThreadUrn(commentUrn: string): string | null {
  const m = /^urn:li:comment:\((urn:li:[^,]+),[^)]+\)$/.exec(commentUrn);
  return m ? m[1] : null;
}

/**
 * A URN as a Rest.li path key: `encodeURIComponent` leaves `(` and `)`
 * alone, and LinkedIn answers a comment URN with them raw with a 400
 * ("Syntax exception in path variables").
 */
function pathKey(urn: string): string {
  return encodeURIComponent(urn).replace(/\(/g, '%28').replace(/\)/g, '%29');
}

function postUrn(platformPostId: string): string {
  return platformPostId.startsWith('urn:li:') ? platformPostId : `urn:li:share:${platformPostId}`;
}

async function call(account: SocialAccount, url: string, init: { method?: 'GET' | 'POST'; body?: unknown } = {}): Promise<Response> {
  try {
    await ensureValidToken(account, 'linkedin', refreshLinkedInToken);
  } catch (error) {
    // error-reporting: log-only — the 401 below performs the real refresh, and a dead token is a reconnect
    console.warn('LinkedIn token refresh failed before a comments call:', error);
  }
  const send = (token: string | undefined) =>
    fetch(url, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${token ?? ''}`,
        'X-Restli-Protocol-Version': '2.0.0',
        'LinkedIn-Version': LINKEDIN_API_VERSION,
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: AbortSignal.timeout(20_000),
    });

  let res = await send(account.accessToken);
  if (res.status === 401 && account.refreshToken) {
    try {
      res = await send(await refreshLinkedInToken(account));
    } catch (error) {
      // error-reporting: log-only — a refresh LinkedIn refuses is a reconnect, answered as one below
      console.warn('LinkedIn token refresh failed on a comments call:', error);
    }
  }
  if (!res.ok) {
    // error-reporting: log-only — an unreadable error body only loses the detail; the status decides the refusal
    const detail = (await res.text().catch(() => '')).slice(0, 300);
    // 403 with a live token: the page's role or the comment scope is missing.
    throw new CommentsPlatformError('linkedin', kindForStatus(res.status), res.status, detail || res.statusText);
  }
  return res;
}

function toComment(c: LinkedInComment, account: SocialAccount, actor: string, parentId: string | null): Comment | null {
  const id = c.commentUrn || c.$URN;
  if (!id) return null;
  const isOwn = c.actor === actor;
  return {
    id,
    parentId,
    author: { name: isOwn ? account.accountName : '', handle: null, avatarUrl: isOwn ? account.profileImageUrl ?? null : null },
    text: c.message?.text ?? '',
    createdAt: typeof c.created?.time === 'number' ? new Date(c.created.time).toISOString() : null,
    likeCount: c.likesSummary?.totalLikes ?? 0,
    canReply: true,
    isOwn,
  };
}

async function listComments(
  account: SocialAccount,
  platformPostId: string,
  opts: { cursor?: string | null; limit: number },
): Promise<CommentPage> {
  const actor = organizationActor(account);
  const urn = postUrn(platformPostId);
  const start = Math.max(0, Number.parseInt(opts.cursor ?? '0', 10) || 0);
  const page = (await (
    await call(account, `${API}/${pathKey(urn)}/comments?start=${start}&count=${opts.limit}`)
  ).json()) as CommentsResponse;

  const elements = page.elements ?? [];
  const comments: Comment[] = [];
  let expanded = 0;
  for (const element of elements) {
    const comment = toComment(element, account, actor, null);
    if (!comment) continue;
    const replyCount = element.commentsSummary?.aggregatedTotalComments ?? element.commentsSummary?.totalFirstLevelComments ?? 0;
    comment.replies = [];
    if (replyCount > 0 && expanded < MAX_THREADS_EXPANDED) {
      expanded++;
      const nested = (await (
        await call(account, `${API}/${pathKey(comment.id)}/comments?start=0&count=50`)
      ).json()) as CommentsResponse;
      comment.replies = (nested.elements ?? [])
        .map((r) => toComment(r, account, actor, r.parentComment ?? comment.id))
        .filter((r): r is Comment => r !== null);
    }
    comments.push(comment);
  }

  const total = page.paging?.total;
  const next = start + elements.length;
  const more = typeof total === 'number' ? next < total : elements.length >= opts.limit;
  return { comments, nextCursor: more && elements.length > 0 ? String(next) : null };
}

async function replyToComment(
  account: SocialAccount,
  platformPostId: string,
  commentId: string | null,
  text: string,
): Promise<Comment> {
  const actor = commentActor(account);
  const urn = postUrn(platformPostId);
  // A nested reply is created under its parent comment, with `parentComment`
  // set and `object` the thread the parent belongs to: the URN inside the
  // comment URN (`urn:li:comment:(urn:li:activity:…,…)`). LinkedIn answers a
  // share URN there with a 400, because a share's comments live on its activity.
  const target = commentId ?? urn;
  const body: Record<string, unknown> = { actor, object: commentId ? commentThreadUrn(commentId) ?? urn : urn, message: { text } };
  if (commentId) body.parentComment = commentId;

  const res = await call(account, `${API}/${pathKey(target)}/comments`, { method: 'POST', body });
  // error-reporting: log-only — LinkedIn may answer 201 with no body; the x-restli-id header names the comment
  const created = (await res.json().catch(() => ({}))) as LinkedInComment;
  const id = created.commentUrn || created.$URN || res.headers.get('x-restli-id') || '';
  return (
    toComment({ ...created, commentUrn: id, actor, message: { text }, created: created.created ?? { time: Date.now() } }, account, actor, commentId) ?? {
      id,
      parentId: commentId,
      author: { name: account.accountName, handle: null, avatarUrl: account.profileImageUrl ?? null },
      text,
      createdAt: new Date().toISOString(),
      canReply: true,
      isOwn: true,
    }
  );
}

export const linkedinComments: CommentsAdapter = { listComments, replyToComment };
