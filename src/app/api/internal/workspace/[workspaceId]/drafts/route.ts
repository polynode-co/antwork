import { withAspectFit } from '@/lib/posts/aspect-fit-hint';
import { createHash } from 'crypto';
import { withTagUrls } from '@/lib/posts/tagged-mentions';
import { NextRequest, NextResponse } from 'next/server';
import { draftAccountWarnings } from '@/lib/posts/account-guard';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { createPosts, type TargetResult } from '@/lib/posts/create-posts';
import { proposedTimeConflict } from '@/lib/posts/daily-cap';
import { assessPost } from '@/lib/posts/post-readiness';
import { PREFILLED_SETTINGS_MESSAGE } from '@/lib/posts/mcp-hints';
import {
  assertLibraryMedia,
  createDraftContext,
  describePlatformOptions,
  asSocialAccount,
  draftBoardNotice,
  type DraftContext,
} from '@/lib/posts/draft-input';
import type { SocialAccount } from '@/types/database';
import { youtubeChannelUrl } from '@/lib/platforms/display-handle';
import {
  loadDraftAccounts,
  mintCampaignId,
  prepareDraft,
  resolvedTargetsFor,
  type DraftSpec,
  type PreparedDraft,
} from '@/lib/posts/draft-entries';
import { slackChannelContext } from '@/lib/posts/slack-channel-input';
import { recordRoutinePosts, routineGate } from '@/lib/routines/routines';
import { firstCommentCheck } from '@/lib/comments/first-comment-plan';
import { youtubeExtrasCheck } from '@/lib/platforms/youtube/extras-notice';
import { routineAgentRefusal } from '@/lib/routines/http';

type Json = Record<string, unknown>;

/**
 * Drafts one call may write: create_post's `posts` bound (`_MAX_CREATE_POSTS`).
 * Each draft is a few Firestore writes and reads here, so 25 stays well inside
 * the agent's 20s timeout.
 */
const MAX_DRAFTS = 25;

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

/** The created draft as the agent's result needs it: what was stored and what it still needs. */
async function describeDraft(
  ctx: DraftContext,
  draft: PreparedDraft,
  postId: string,
  mediaUrls: string[],
  firstCommentPlan: ReturnType<typeof firstCommentCheck>,
  youtubeExtras: ReturnType<typeof youtubeExtrasCheck>
): Promise<Json> {
  const { account, platform, entry, platformMetadata, prefilled } = draft;
  const assessment = await assessPost(
    { id: postId, platform, accountId: entry.ref, text: entry.text, mediaUrls, platformMetadata, userTags: draft.userTags },
    { phase: 'draft', workspaceId: ctx.workspaceId, withTikTokChoices: true }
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
  // Which YouTube channel, for a Google login holding several (brand accounts).
  const channelUrl = youtubeChannelUrl(account);
  if (channelUrl) row.channelUrl = channelUrl;
  if (draft.userTags?.length) row.userTags = withTagUrls(draft.userTags);
  if (draft.tagChecks?.length) row.tagChecks = draft.tagChecks;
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
  // Slack: where the post goes. Its own channel, else the account's default
  // at send time; with neither, the channels and the question to ask, and the
  // draft cannot publish yet (`slack_channel_required` at dispatch).
  let slackUnresolved = false;
  if (platform === 'slack') {
    if (draft.slackChannel) {
      row.slackChannel = { id: draft.slackChannel.id, name: draft.slackChannel.name ? `#${draft.slackChannel.name}` : null, source: 'post' };
    } else {
      const context = await slackChannelContext(asSocialAccount(account) as SocialAccount);
      const fallback = context.defaultSlackChannel as Json | null;
      if (fallback) {
        row.slackChannel = { ...fallback, source: 'default' };
      } else {
        slackUnresolved = true;
        row.slackChannel = { channelChosen: false, slackChannels: context.slackChannels, message: context.slackChannelInstruction, cannotPublish: true };
      }
    }
  }
  if (assessment.platformMediaRules) row.platformMediaRules = assessment.platformMediaRules;
  if (assessment.derivedTitle) row.derivedTitle = assessment.derivedTitle;
  if (draft.note) row.note = draft.note;
  // A first comment that will not post: Free keeps it (`paid_plan` at publish),
  // an account without the comment permission would fail it (#3371).
  const planNotice = await firstCommentPlan(platformMetadata, entry.ref, account);
  if (planNotice) Object.assign(row, planNotice);
  // A playlist or captions the publisher will skip (no youtube.force-ssl yet, #3460).
  const extras = await youtubeExtras(platform, platformMetadata, entry.ref, typeof account.ownerId === 'string' ? account.ownerId : null);
  if (extras) Object.assign(row, extras);
  if (assessment.mentions) row.mentions = assessment.mentions;
  // A file the platform refuses (an Instagram feed image's ratio): the same
  // answer, and the same add_media(fit) way out, as attach_media and the send.
  if (assessment.publishBlocker) row.publishBlocker = withAspectFit(assessment.publishBlocker, postId);
  // What the readiness checks found blocking. The agent adds the two it owns
  // the answer to — a Pinterest board question (`pinterestBoard`) and an
  // account to reconnect — before choosing the draft's next step.
  row.blocked = assessment.blocked || slackUnresolved;
  return row;
}

/**
 * A draft that was not written because the account already has it unsent:
 * that post, for the agent to use instead.
 */
function describeDuplicate(workspaceId: string, draft: PreparedDraft, post: TargetResult): Json {
  const dup = post.duplicateOf!;
  return {
    status: 'duplicate',
    postId: dup.postId,
    duplicateOf: dup.postId,
    existingStatus: dup.status,
    existingAt: dup.at,
    accountId: draft.entry.ref,
    platform: draft.platform,
    accountName: draft.account.accountName ?? '',
    text: draft.entry.text,
    workspaceId,
  };
}

/**
 * POST /api/internal/workspace/[workspaceId]/drafts
 *
 * Called by the agent service (OIDC auth) for `create_post` (and its
 * `variants` or `posts`). Each draft goes through the checks the
 * agent ran (`draft-input.ts`), is written by `createPosts`, and is described
 * by `assessPost`, so the tool results stay what they were.
 *
 * Body: { ownerId, requestId, campaignId?, mediaUrls?, scheduledFor?, firstMustSucceed?, allowDuplicate?, routineId?, client?,
 *         drafts: [{ accountId, text, hashtags?, goal?, userTags?, pinterestBoardId?, slackChannel?, platformOptions? }] }
 * 200:  { campaignId?, createdCount, posts: [{ status: 'created', postId, … } | { status: 'rejected', accountId, error, … }],
 *         accountWarnings: { [accountId]: issues } } — per new draft's account, what keeps it from
 *         publishing (`draftAccountWarnings`), empty when nothing does.
 *
 * A draft fails alone, as a `rejected` row. `firstMustSucceed` (create_post
 * with variants) writes nothing when the first is refused, as the tool never
 * drafted variants of a post it could not save. `requestId` makes a retry
 * return the drafts it already wrote. A draft whose text and media equal an
 * unsent post of its account from the last 30 days is not written: its row is
 * `{ status: 'duplicate', postId, duplicateOf, ... }`, the existing post
 * (`refuseDuplicates` in `createPosts`), unless `allowDuplicate`. With
 * `firstMustSucceed`, a duplicate first draft writes nothing and comes back
 * alone. Whole-request refusals are coded 400s:
 * `invalid_arguments`, `too_many_posts`, `media_not_in_library`.
 *
 * `routineId` (create_post during a routine run): the drafts must be on the
 * routine's accounts and fit its open run (`routineGate`, 409 `routine_*`,
 * nothing written); the ones written are recorded on the run.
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
        { error: 'too_many_posts', message: `One call drafts at most ${MAX_DRAFTS} posts. Send the rest in another call.` },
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

    if (body.routineId != null && (typeof body.routineId !== 'string' || !body.routineId)) return invalid('routineId must be a string.');
    const routineId = typeof body.routineId === 'string' ? body.routineId : null;
    if (routineId) {
      const gate = await routineGate({
        routineId,
        workspaceId,
        action: 'draft',
        accountIds: drafts.map((d) => d.accountId),
        newPosts: drafts.length,
      });
      // error-reporting: log-only — the routine's own limits, a refusal the model relays.
      if (!gate.ok) return routineAgentRefusal(gate);
    }

    const notInLibrary = await assertLibraryMedia(workspaceId, mediaUrls);
    if (notInLibrary) {
      // error-reporting: log-only — a file outside the workspace library, a
      // product refusal: the model imports it with add_media(url=...).
      return NextResponse.json(notInLibrary, { status: 400 });
    }

    // The agent mints `camp-<12hex>` (it is the `utm_campaign` of every link);
    // the same shape if it ever sends several drafts without one.
    const campaignId = (body.campaignId as string | undefined) || (drafts.length > 1 ? mintCampaignId() : undefined);

    const accounts = await loadDraftAccounts(drafts.map((d) => d.accountId));

    const ctx = createDraftContext(workspaceId);
    const firstCommentPlan = firstCommentCheck(workspaceId, { actorId: ownerId });
    const youtubeExtras = youtubeExtrasCheck(workspaceId);
    const rows: Json[] = [];
    const prepared: PreparedDraft[] = [];
    for (const [index, spec] of drafts.entries()) {
      const outcome = await prepareDraft(ctx, spec, index, accounts.get(spec.accountId), 'mcp');
      if ('error' in outcome) {
        rows[index] = { status: 'rejected', accountId: spec.accountId, ...outcome };
        if (index === 0 && body.firstMustSucceed === true) {
          return NextResponse.json({ ...(campaignId ? { campaignId } : {}), createdCount: 0, posts: [rows[0]] });
        }
        continue;
      }
      prepared.push(outcome);
    }

    const hasProposedTime = body.scheduledFor !== undefined && body.scheduledFor !== null;
    if (prepared.length) {
      const resolved = resolvedTargetsFor(prepared);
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
        hasProposedTime,
        checkSimilar: true,
        refuseDuplicates: body.allowDuplicate !== true,
        duplicateOfFirstStops: body.firstMustSucceed === true && prepared[0]?.index === 0,
      });
      const first = result.posts[0];
      if (body.firstMustSucceed === true && prepared[0]?.index === 0 && first?.status === 'duplicate') {
        return NextResponse.json({
          ...(campaignId ? { campaignId } : {}),
          createdCount: 0,
          posts: [describeDuplicate(workspaceId, prepared[0], first)],
          accountWarnings: {},
        });
      }
      for (const [i, post] of result.posts.entries()) {
        const draft = prepared[i];
        if (post.status === 'duplicate') {
          rows[draft.index] = describeDuplicate(workspaceId, draft, post);
          continue;
        }
        // A proposed time the cap would refuse, said now rather than at schedule_post.
        const conflict =
          post.status === 'queued' && post.postId && hasProposedTime
            ? await proposedTimeConflict({
                ownerId,
                workspaceId,
                accountId: draft.account.id,
                platform: draft.platform,
                at: scheduledDate,
              })
            : null;
        rows[draft.index] =
          post.status === 'queued' && post.postId
            ? {
                ...(await describeDraft(ctx, draft, post.postId, mediaUrls, firstCommentPlan, youtubeExtras)),
                ...(post.similarRecent ? { similarRecent: post.similarRecent } : {}),
                ...(conflict ? { proposedTimeConflict: conflict } : {}),
              }
            : { status: 'rejected', accountId: draft.entry.ref, error: post.error || 'Failed to create post.' };
      }
    }

    // Per account of a new draft, what keeps it from publishing (a dead token,
    // an unpaid account): named beside the draft, which is still saved.
    const created = rows.filter((r) => r.status === 'created');
    if (routineId) {
      await recordRoutinePosts({
        routineId,
        kind: 'drafted',
        postIds: created.map((r) => r.postId as string),
        client: typeof body.client === 'string' ? body.client : null,
      });
    }
    const accountWarnings = await draftAccountWarnings(
      workspaceId,
      created.map((r) => r.accountId as string),
      ownerId
    );

    return NextResponse.json({
      ...(campaignId ? { campaignId } : {}),
      createdCount: created.length,
      posts: rows,
      accountWarnings,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.create_drafts', {
      body: { error: 'Failed to create drafts' },
      workspaceId,
    });
  }
}
