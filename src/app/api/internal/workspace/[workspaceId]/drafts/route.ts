import { createHash, randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { SUPPORTED_PLATFORMS, createPosts, type CreatePostEntry, type ResolvedTarget } from '@/lib/posts/create-posts';
import { foldHashtagsForPlatform } from '@/lib/posts/fold-hashtags';
import { assessPost } from '@/lib/posts/post-readiness';
import { PREFILLED_SETTINGS_MESSAGE } from '@/lib/posts/mcp-hints';
import {
  applyPostDefaults,
  assertLibraryMedia,
  createDraftContext,
  describePlatformOptions,
  draftBoardNotice,
  normalizeMcpPlatformOptions,
  resolveUserTags,
  validateBoardChoice,
  type DraftAccount,
  type DraftContext,
  type DraftRefusal,
} from '@/lib/posts/draft-input';
import type { Platform } from '@/lib/platforms/common/text-validations';
import type { UserTag } from '@/types/database';

type Json = Record<string, unknown>;

/** Drafts one call may write: a campaign's bound (`_MAX_CAMPAIGN_POSTS`), above create_post's four versions. */
const MAX_DRAFTS = 10;

interface DraftSpec {
  accountId: string;
  text: string;
  hashtags?: string[] | null;
  goal?: string | null;
  userTags?: unknown;
  pinterestBoardId?: string | null;
  platformOptions?: unknown;
}

/** A draft that passed every check, ready to write and describe. */
interface Prepared {
  index: number;
  account: DraftAccount;
  platform: Platform;
  entry: CreatePostEntry & { text: string; hashtags: string[] };
  userTags: UserTag[] | null;
  platformMetadata: Record<string, Json> | null;
  prefilled: Json;
  effectiveBoard: string | null;
}

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// error-reporting: log-only — a malformed request from the agent, refused with
// a code; nothing was written.
const invalid = (message: string) => NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

function isDraftSpec(value: unknown): value is DraftSpec {
  if (!isObject(value)) return false;
  if (typeof value.accountId !== 'string' || !value.accountId || typeof value.text !== 'string') return false;
  const hashtags = value.hashtags;
  return hashtags === undefined || hashtags === null || (Array.isArray(hashtags) && hashtags.every((t) => typeof t === 'string'));
}

/** `posts/<id>` for draft `index` of this request: a retry writes the same ids. */
function draftDocId(ownerId: string, requestId: string, index: number): string {
  return createHash('sha256').update(`${ownerId}:${requestId}:${index}`).digest('hex').slice(0, 20);
}

/**
 * Every check `_draft_one_post` ran before its write, in its order, so a draft
 * is refused with the same answer: the account, its platform, hashtags folded,
 * tags resolved, the board, the settings, then the remembered settings.
 */
async function prepareDraft(
  ctx: DraftContext,
  spec: DraftSpec,
  index: number,
  account: DraftAccount | undefined
): Promise<Prepared | DraftRefusal> {
  const { accountId } = spec;
  if (!account || account.workspaceId !== ctx.workspaceId || !account.isActive) {
    return {
      error:
        `Social account '${accountId}' not found in this workspace, ` +
        'or it has been disconnected. Call list_social_accounts to ' +
        'find the right account ID.',
    };
  }
  const platform = String(account.platform ?? '') as Platform;
  if (!SUPPORTED_PLATFORMS.includes(platform)) {
    return { error: `Account is bound to an unknown platform: '${platform}'` };
  }

  // Into the text, so they publish and count toward the limit (YouTube keeps
  // them as video tags).
  const folded = foldHashtagsForPlatform(platform, spec.text, spec.hashtags);
  const text = folded.text;
  const hashtags = folded.hashtags ?? [];

  const tags = await resolveUserTags({ account, platform, text, userTags: spec.userTags });
  if ('error' in tags) return tags;

  const boardId = typeof spec.pinterestBoardId === 'string' ? spec.pinterestBoardId.trim() || null : null;
  let metadata: Json | null = null;
  if (boardId) {
    if (platform !== 'pinterest') return { error: 'pinterest_board_id only applies to a Pinterest account.' };
    const problem = await validateBoardChoice(ctx, account, boardId);
    if (problem) return problem;
    metadata = { boardId };
  }

  const settings = normalizeMcpPlatformOptions(platform, spec.platformOptions);
  if ('error' in settings) return settings;
  const chosen = Object.fromEntries(Object.entries(settings.patch).filter(([, v]) => v !== null && v !== undefined));
  if (Object.keys(chosen).length) metadata = { ...(metadata ?? {}), ...chosen };

  // Filled from the account's last published post where the model chose
  // nothing (board, YouTube visibility / category / kids), and reported back.
  const prefilled = await applyPostDefaults(ctx, account, metadata);
  if (Object.keys(prefilled).length) metadata = { ...(metadata ?? {}), ...prefilled };

  const platformMetadata = metadata ? { [accountId]: metadata } : null;
  return {
    index,
    account,
    platform,
    entry: {
      ref: accountId,
      text,
      hashtags,
      ...(tags.userTags ? { userTags: tags.userTags } : {}),
      ...(platformMetadata ? { platformMetadata } : {}),
      ...(spec.goal ? { goal: spec.goal } : {}),
    },
    userTags: tags.userTags,
    platformMetadata,
    prefilled,
    effectiveBoard: boardId || (typeof prefilled.boardId === 'string' ? prefilled.boardId : null),
  };
}

/** The created draft as the agent's result needs it: what was stored and what it still needs. */
async function describeDraft(
  ctx: DraftContext,
  draft: Prepared,
  postId: string,
  mediaUrls: string[]
): Promise<Json> {
  const { account, platform, entry, platformMetadata, prefilled } = draft;
  const assessment = await assessPost(
    { id: postId, platform, accountId: entry.ref, text: entry.text, mediaUrls, platformMetadata, userTags: draft.userTags },
    { phase: 'draft', workspaceId: ctx.workspaceId }
  );

  const row: Json = {
    status: 'created',
    postId,
    accountId: entry.ref,
    platform,
    accountName: account.accountName ?? '',
    accountHandle: account.accountHandle ?? '',
    text: entry.text,
    hashtags: entry.hashtags,
    ...assessment.chars,
  };
  if (draft.userTags?.length) row.userTags = draft.userTags;
  if (platformMetadata) row.platformMetadata = platformMetadata;
  if (Object.keys(prefilled).length) row.prefilledSettings = { values: prefilled, message: PREFILLED_SETTINGS_MESSAGE };
  const options = describePlatformOptions({ platform, accountId: entry.ref, platformMetadata });
  if (options) row.platformOptions = options;
  if (entry.goal) row.goal = entry.goal;
  if (mediaUrls.length) row.mediaUrls = mediaUrls;
  if (assessment.mediaRequired) row.mediaRequired = assessment.mediaRequired;
  if (assessment.settingsRequired) row.settingsRequired = assessment.settingsRequired;
  if (platform === 'pinterest') {
    if (draft.effectiveBoard) row.pinterestBoardId = draft.effectiveBoard;
    const notice = await draftBoardNotice(ctx, account, draft.effectiveBoard);
    if (notice) row.pinterestBoard = notice;
  }
  if (assessment.platformMediaRules) row.platformMediaRules = assessment.platformMediaRules;
  if (assessment.derivedTitle) row.derivedTitle = assessment.derivedTitle;
  if (assessment.mentions) row.mentions = assessment.mentions;
  // What the readiness checks found blocking. The agent adds the two it owns
  // the answer to — a Pinterest board question (`pinterestBoard`) and an
  // account to reconnect — before choosing the draft's next step.
  row.blocked = assessment.blocked;
  return row;
}

/**
 * POST /api/internal/workspace/[workspaceId]/drafts
 *
 * Called by the agent service (OIDC auth) for `create_post` (and its
 * `variants`) and `create_campaign`. Each draft goes through the checks the
 * agent ran (`draft-input.ts`), is written by `createPosts`, and is described
 * by `assessPost`, so the tool results stay what they were.
 *
 * Body: { ownerId, requestId, campaignId?, mediaUrls?, scheduledFor?, firstMustSucceed?,
 *         drafts: [{ accountId, text, hashtags?, goal?, userTags?, pinterestBoardId?, platformOptions? }] }
 * 200:  { campaignId?, createdCount, posts: [{ status: 'created', postId, … } | { status: 'rejected', accountId, error, … }] }
 *
 * A draft fails alone, as a `rejected` row. `firstMustSucceed` (create_post
 * with variants) writes nothing when the first is refused, as the tool never
 * drafted variants of a post it could not save. `requestId` makes a retry
 * return the drafts it already wrote. Whole-request refusals are coded 400s:
 * `invalid_arguments`, `too_many_posts`, `media_not_in_library`.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as Json;
    const { ownerId, requestId, drafts } = body;
    if (typeof ownerId !== 'string' || !ownerId) return invalid('ownerId is required.');
    if (typeof requestId !== 'string' || !requestId) return invalid('requestId is required.');
    if (!Array.isArray(drafts) || drafts.length === 0) return invalid('drafts must be a non-empty list.');
    if (drafts.length > MAX_DRAFTS) {
      // error-reporting: log-only — the campaign bound, a refusal the model splits.
      return NextResponse.json(
        { error: 'too_many_posts', message: `A campaign covers at most ${MAX_DRAFTS} accounts.` },
        { status: 400 }
      );
    }
    if (!drafts.every(isDraftSpec)) return invalid('Each draft needs an accountId and a text.');
    const mediaUrls = body.mediaUrls ?? [];
    if (!Array.isArray(mediaUrls) || !mediaUrls.every((u) => typeof u === 'string')) {
      return invalid('mediaUrls must be a list of URLs.');
    }
    let scheduledDate = new Date();
    if (body.scheduledFor !== undefined && body.scheduledFor !== null) {
      scheduledDate = new Date(String(body.scheduledFor));
      if (Number.isNaN(scheduledDate.getTime())) return invalid('scheduledFor must be an ISO 8601 time.');
    }
    if (body.campaignId !== undefined && body.campaignId !== null && typeof body.campaignId !== 'string') {
      return invalid('campaignId must be a string.');
    }

    if (!(await isWorkspaceMember(ownerId, workspaceId))) {
      return NextResponse.json({ error: 'Owner is not a member of this workspace' }, { status: 403 });
    }

    const notInLibrary = await assertLibraryMedia(workspaceId, mediaUrls);
    if (notInLibrary) {
      // error-reporting: log-only — a file outside the workspace library, a
      // product refusal: the model imports it with add_media(url=...).
      return NextResponse.json(notInLibrary, { status: 400 });
    }

    // The agent mints `camp-<12hex>` (it is the `utm_campaign` of every link);
    // the same shape if it ever sends several drafts without one.
    const campaignId =
      (body.campaignId as string | undefined) || (drafts.length > 1 ? `camp-${randomBytes(6).toString('hex')}` : undefined);

    const db = getAdminDb();
    const ids = Array.from(new Set(drafts.map((d) => d.accountId)));
    const snaps = await db.getAll(...ids.map((id) => db.collection('social_accounts').doc(id)));
    const accounts = new Map<string, DraftAccount>();
    for (const snap of snaps) if (snap.exists) accounts.set(snap.id, { ...snap.data(), id: snap.id });

    const ctx = createDraftContext(workspaceId);
    const rows: Json[] = [];
    const prepared: Prepared[] = [];
    for (const [index, spec] of drafts.entries()) {
      const outcome = await prepareDraft(ctx, spec, index, accounts.get(spec.accountId));
      if ('error' in outcome) {
        rows[index] = { status: 'rejected', accountId: spec.accountId, ...outcome };
        if (index === 0 && body.firstMustSucceed === true) {
          return NextResponse.json({ ...(campaignId ? { campaignId } : {}), createdCount: 0, posts: [rows[0]] });
        }
        continue;
      }
      prepared.push(outcome);
    }

    if (prepared.length) {
      const resolved = new Map<string, ResolvedTarget>(
        prepared.map((d) => [
          d.entry.ref,
          { ref: d.entry.ref, accountId: d.entry.ref, platform: d.platform, label: String(d.account.accountName || d.platform), active: true },
        ])
      );
      const result = await createPosts({
        ownerId,
        workspaceId,
        entries: prepared.map((d) => d.entry),
        content: { mediaUrls },
        scheduledDate,
        isDraft: true,
        publishNow: false,
        status: 'draft',
        campaignId,
        createdVia: 'mcp',
        // Drafts never reach commitPost, so no quota surface is read.
        surface: 'internal_schedule',
        resolved,
        requireResolvedAccount: true,
        docIdFor: (i) => draftDocId(ownerId, requestId, prepared[i].index),
        hasProposedTime: body.scheduledFor !== undefined && body.scheduledFor !== null,
      });
      for (const [i, post] of result.posts.entries()) {
        const draft = prepared[i];
        rows[draft.index] =
          post.status === 'queued' && post.postId
            ? await describeDraft(ctx, draft, post.postId, mediaUrls)
            : { status: 'rejected', accountId: draft.entry.ref, error: post.error || 'Failed to create post.' };
      }
    }

    return NextResponse.json({
      ...(campaignId ? { campaignId } : {}),
      createdCount: rows.filter((r) => r.status === 'created').length,
      posts: rows,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.create_drafts', {
      body: { error: 'Failed to create drafts' },
      workspaceId,
    });
  }
}
