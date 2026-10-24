import { createHash } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember, workspaceBillingOwner } from '@/lib/workspace-access';
import { createPosts } from '@/lib/posts/create-posts';
import { updatePost, type UpdateRefusal } from '@/lib/posts/update-post';
import { assessPost, type DraftAssessment } from '@/lib/posts/post-readiness';
import { publishVerdict, type PublishVerdict } from '@/lib/posts/publish-verdict';

/**
 * The composer's single-account draft saves: the Save draft button, save
 * before switching posts, the silent save after the canvas pushes new text or
 * media, and Clone. They used to write `posts` straight from the browser
 * (`DatabaseService.saveDraftPost` / `updateDraftIfPresent`); now they go
 * through the same engine as every other post write.
 *
 * - `POST` creates: `createPosts` with one entry and `docIdFor`, keyed by a
 *   request id the browser mints once per new draft. A retried or doubled
 *   first save finds the draft it already wrote and replaces its content
 *   with this request's, so it converges on the latest state and never makes
 *   two drafts.
 * - `PUT` updates: `updatePost` in the composer's replace mode
 *   (`content: {replace}`, `platformMetadata: {replace}`), `status: 'draft'`.
 *
 * Drafts stay permissive, as the browser write was: no account, no text and
 * no media all save, and no plan check runs (drafts are free). The answer
 * carries `assessPost`'s draft-phase readiness and `publish`, what would stop
 * a send of the saved state now (`publishVerdict`: the dispatch guards, the
 * Pinterest board, the TikTok creator's rules, the daily cap). The composer's
 * validation bar shows both while the post on screen is the one saved
 * (`compose/server-readiness.ts`). `publish` is this route's alone: MCP and
 * the REST API answer with their own refusals when they send.
 *
 * Concurrency: last write wins, as it did when the browser wrote directly.
 * The browser sends one save per post at a time, newest state last
 * (`draft-saver.ts`), so the composer cannot reorder its own saves; an edit
 * from MCP or another tab in between is overwritten by the next composer
 * save, exactly as before.
 */

type Json = Record<string, unknown>;

interface DraftBody {
  content: Json & { text: string; mediaUrls: string[] };
  accountId?: string;
  scheduledFor: Date;
  platformMetadata?: Json;
}

const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The draft's document id: one per user and request id, so a retry finds it. */
function composerDraftId(userId: string, requestId: string): string {
  return createHash('sha256').update(`web:${userId}:${requestId}`).digest('hex').slice(0, 20);
}

function parseDraft(raw: unknown): DraftBody | string {
  if (!isObject(raw)) return 'draft is required';
  const content = raw.content;
  if (!isObject(content)) return 'draft.content is required';
  const text = content.text ?? '';
  if (typeof text !== 'string') return 'draft.content.text must be a string';
  const mediaUrls = content.mediaUrls ?? [];
  if (!Array.isArray(mediaUrls) || mediaUrls.some((u) => typeof u !== 'string')) {
    return 'draft.content.mediaUrls must be a list of URLs';
  }
  if (content.userTags !== undefined && !Array.isArray(content.userTags)) {
    return 'draft.content.userTags must be a list';
  }
  if (raw.accountId !== undefined && raw.accountId !== null && typeof raw.accountId !== 'string') {
    return 'draft.accountId must be a string';
  }
  const scheduledFor = new Date(String(raw.scheduledFor ?? ''));
  if (Number.isNaN(scheduledFor.getTime())) return 'draft.scheduledFor must be a date';
  if (raw.platformMetadata !== undefined && !isObject(raw.platformMetadata)) {
    return 'draft.platformMetadata must be an object';
  }
  return {
    content: { ...content, text, mediaUrls: mediaUrls as string[] },
    ...(typeof raw.accountId === 'string' && raw.accountId ? { accountId: raw.accountId } : {}),
    scheduledFor,
    ...(raw.platformMetadata !== undefined ? { platformMetadata: raw.platformMetadata as Json } : {}),
  };
}

/** Readiness never fails a save: it is advice, and the draft is already written. */
async function readinessOf(postId: string, workspaceId: string, post: Json): Promise<DraftAssessment | null> {
  try {
    const content = isObject(post.content) ? post.content : {};
    return await assessPost(
      {
        id: postId,
        workspaceId,
        platform: (post.platform as string | undefined) ?? null,
        accountId: (post.accountId as string | undefined) ?? null,
        content: content as DraftBody['content'],
        userTags: content.userTags,
        platformMetadata: post.platformMetadata,
      },
      { phase: 'draft', workspaceId },
    );
  } catch (error) {
    // error-reporting: log-only — readiness is advice on a draft that is
    // already saved; the composer's own validation bar still runs.
    console.warn('[posts/draft] readiness failed:', error);
    return null;
  }
}

/** The same: advice, so a failure answers null and the save stands. */
async function publishOf(
  postId: string,
  workspaceId: string,
  ownerOf: () => Promise<string>,
  post: Json,
): Promise<PublishVerdict | null> {
  // Nothing sends a post bound to no account, so there is nothing to judge.
  if (!post.accountId) return null;
  try {
    return await publishVerdict({ postId, workspaceId, ownerId: await ownerOf(), post });
  } catch (error) {
    // error-reporting: log-only — the draft is saved; the send runs every
    // one of these checks again and answers for itself.
    console.warn('[posts/draft] publish verdict failed:', error);
    return null;
  }
}

/** The stored post's owner, whose tier sets its daily cap. */
function storedOwner(post: Json, actorId: string): () => Promise<string> {
  const ownerId = typeof post.ownerId === 'string' && post.ownerId ? post.ownerId : actorId;
  return async () => ownerId;
}

/** Both answers for the saved state, read side by side. */
async function answersFor(postId: string, workspaceId: string, ownerOf: () => Promise<string>, post: Json) {
  const [readiness, publish] = await Promise.all([
    readinessOf(postId, workspaceId, post),
    publishOf(postId, workspaceId, ownerOf, post),
  ]);
  return { readiness, publish };
}

/** The account the draft is bound to, when it is one of this workspace's. */
async function accountIn(workspaceId: unknown, accountId: string | undefined) {
  if (!accountId) return undefined;
  const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
  const data = snap.exists ? snap.data() : undefined;
  return data?.platform && data.workspaceId === workspaceId
    ? { id: accountId, platform: String(data.platform).toLowerCase() }
    : undefined;
}

// error-reporting: log-only — each is a product outcome the composer handles
// (a vanished or read-only post is skipped by the silent saves and named by the
// explicit one).
function refusalResponse(refusal: Exclude<UpdateRefusal, { kind: 'schedule_failed' }>) {
  switch (refusal.kind) {
    case 'not_found':
      return NextResponse.json({ error: 'This draft no longer exists', code: 'post_not_found' }, { status: 404 });
    case 'forbidden':
      return NextResponse.json({ error: "Forbidden - not a member of this post's workspace", code: 'forbidden' }, { status: 403 });
    case 'published':
      return NextResponse.json({ error: 'Cannot edit posts that have been published', code: 'post_already_published' }, { status: 409 });
    default:
      return NextResponse.json({ error: 'Only drafts and failed posts are saved as drafts', code: 'post_not_draft' }, { status: 409 });
  }
}

/**
 * Replace a draft's composer-owned fields. Shared by PUT and by a POST whose
 * draft already exists (a retried first save).
 */
async function replaceDraft(postId: string, userId: string, post: Json, draft: DraftBody) {
  // A scheduled post is read-only in the composer until it is unscheduled
  // (`/api/posts/disapprove`, which cancels its Cloud Task). Writing `draft`
  // over it here would unschedule it as a side effect of a silent save.
  if (post.status === 'scheduled') {
    return { outcome: { ok: false as const, refusal: { kind: 'not_editable' as const, status: 'scheduled' } } };
  }
  const account = await accountIn(post.workspaceId, draft.accountId);
  const outcome = await updatePost({
    postId,
    actorId: userId,
    // Membership was checked by the caller; this pins the post to that workspace.
    workspaceId: post.workspaceId as string,
    post,
    content: { replace: draft.content },
    ...(draft.platformMetadata !== undefined ? { platformMetadata: { replace: draft.platformMetadata } } : {}),
    ...(account ? { account } : {}),
    status: 'draft',
    scheduledFor: draft.scheduledFor,
    surface: 'web',
  });
  return { outcome, account };
}

/** The post as it reads after `replaceDraft`, for readiness, without a second read. */
function afterReplace(post: Json, draft: DraftBody, account?: { id: string; platform: string }): Json {
  return {
    ...post,
    content: draft.content,
    ...(draft.platformMetadata !== undefined ? { platformMetadata: draft.platformMetadata } : {}),
    ...(account ? { accountId: account.id, platform: account.platform } : {}),
  };
}

export async function POST(request: NextRequest) {
  let userId: string | undefined;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;

    // error-reporting: log-only — an unparseable body is answered as a 400 below
    const body = (await request.json().catch(() => null)) as Json | null;
    const workspaceId = body?.workspaceId;
    const requestId = body?.requestId;
    if (typeof workspaceId !== 'string' || !workspaceId) {
      return NextResponse.json({ error: 'workspaceId is required', code: 'invalid_arguments' }, { status: 400 });
    }
    if (typeof requestId !== 'string' || !REQUEST_ID.test(requestId)) {
      return NextResponse.json({ error: 'requestId is required', code: 'invalid_arguments' }, { status: 400 });
    }
    const draft = parseDraft(body?.draft);
    if (typeof draft === 'string') {
      return NextResponse.json({ error: draft, code: 'invalid_arguments' }, { status: 400 });
    }
    if (!(await isWorkspaceMember(userId, workspaceId))) {
      return NextResponse.json({ error: 'Forbidden - not a member of this workspace', code: 'forbidden' }, { status: 403 });
    }

    const postId = composerDraftId(userId, requestId);
    const result = await createPosts({
      ownerId: userId,
      workspaceId,
      entries: [{ ref: draft.accountId ?? '', ...(draft.platformMetadata !== undefined ? { platformMetadata: draft.platformMetadata } : {}) }],
      content: draft.content,
      scheduledDate: draft.scheduledFor,
      isDraft: true,
      publishNow: false,
      status: 'draft',
      createdVia: 'web',
      // Drafts never touch the quota; the label is only for a commit.
      surface: 'web_create',
      docIdFor: () => postId,
    });
    const written = result.posts[0];
    if (!written?.postId) {
      // A draft refuses nothing, so this is ours to look at.
      throw new Error(`createPosts wrote no draft: ${written?.reason ?? 'no result'}`);
    }

    if (written.existing) {
      // The same first save, retried or sent twice: the draft is there, so
      // this request's state replaces it, and the newest one sent wins.
      const snap = await getAdminDb().collection('posts').doc(postId).get();
      const post = snap.data() ?? {};
      const { outcome, account } = await replaceDraft(postId, userId, post, draft);
      if (!outcome.ok) {
        if (outcome.refusal.kind === 'schedule_failed') throw outcome.refusal.error;
        return refusalResponse(outcome.refusal);
      }
      const saved = afterReplace(post, draft, account);
      return NextResponse.json({ postId, created: false, ...(await answersFor(postId, workspaceId, storedOwner(post, userId), saved)) });
    }

    const saved: Json = {
      content: draft.content,
      platformMetadata: draft.platformMetadata,
      ...(written.accountId && written.platform ? { accountId: written.accountId, platform: written.platform } : {}),
    };
    // The daily cap is the billing owner's, as the new post's `ownerId` is.
    const actorId = userId;
    const ownerOf = () => workspaceBillingOwner(workspaceId, actorId);
    return NextResponse.json({ postId, created: true, ...(await answersFor(postId, workspaceId, ownerOf, saved)) });
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.draft.create', {
      distinctId: userId,
      body: { error: 'Failed to save draft' },
    });
  }
}

export async function PUT(request: NextRequest) {
  let userId: string | undefined;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;

    // error-reporting: log-only — an unparseable body is answered as a 400 below
    const body = (await request.json().catch(() => null)) as Json | null;
    const postId = body?.postId;
    if (typeof postId !== 'string' || !postId || postId.includes('/')) {
      return NextResponse.json({ error: 'postId is required', code: 'invalid_arguments' }, { status: 400 });
    }
    const draft = parseDraft(body?.draft);
    if (typeof draft === 'string') {
      return NextResponse.json({ error: draft, code: 'invalid_arguments' }, { status: 400 });
    }

    const snap = await getAdminDb().collection('posts').doc(postId).get();
    if (!snap.exists) return refusalResponse({ kind: 'not_found' });
    const post = snap.data() ?? {};
    // Membership before anything about the post is revealed.
    if (!(await isWorkspaceMember(userId, post.workspaceId as string | undefined))) {
      return refusalResponse({ kind: 'forbidden' });
    }

    const { outcome, account } = await replaceDraft(postId, userId, post, draft);
    if (!outcome.ok) {
      if (outcome.refusal.kind === 'schedule_failed') throw outcome.refusal.error;
      return refusalResponse(outcome.refusal);
    }
    const saved = afterReplace(post, draft, account);
    return NextResponse.json({
      postId,
      created: false,
      ...(await answersFor(postId, post.workspaceId as string, storedOwner(post, userId), saved)),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.draft.update', {
      distinctId: userId,
      body: { error: 'Failed to save draft' },
    });
  }
}
