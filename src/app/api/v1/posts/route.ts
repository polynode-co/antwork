import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { isBeyondOwnerHorizon, scheduleTooFarDetails } from '@/lib/posts/schedule-horizon';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { hasScope, type ApiKeyScope } from '@/lib/api-keys/types';
import {
  createPosts,
  resolveTargets,
  type CreatePostsResult,
  type ResolvedTarget,
} from '@/lib/posts/create-posts';
import { mapPlatformOptions } from '@/lib/api-v1/options';
import { extractFirebaseStorageUrl } from '@/lib/platforms/common/media-specs';
import { isMediaUrl, resolveMediaRefs } from '@/lib/media/library';
import { serializePost } from '@/lib/api-v1/serialize';
import { clientLinkNames } from '@/lib/posts/approval-summary';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  MAX_TARGETS_PER_REQUEST,
  POST_STATUSES,
} from '@/lib/api-v1/constants';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { listPosts, type ListPostsFilters } from '@/lib/posts/list-posts';
import { ATTENTION_MAX_PER_BUCKET, agentAttention } from '@/lib/posts/agent-post-reads';
import {
  beginIdempotent,
  completeIdempotent,
  hashRequestBody,
  releaseIdempotent,
  withIdempotency,
} from '@/lib/api-v1/idempotency';
import { readUpdateEntries, updatePosts } from '@/lib/api-v1/update-batch';
import { parsePostEntries } from '@/lib/api-v1/post-entries';
import { postReadiness, postResultLinks } from '@/lib/api-v1/post-result';
import { batchAnswer, rejectedRow, type PostResultRow } from '@/lib/api-v1/post-batch';
import { publicRefusalCode } from '@/lib/api-v1/refusal-codes';
import { resolveTikTokEntry } from '@/lib/platforms/tiktok/dispatch-settings';
import { asSocialAccount, assertLibraryMedia, createDraftContext, validateBoardChoice } from '@/lib/posts/draft-input';
import { resolveSlackChannelChoice } from '@/lib/posts/slack-channel-input';
import {
  loadDraftAccounts,
  mintCampaignId,
  prepareDraft,
  resolvedTargetsFor,
  type PreparedDraft,
} from '@/lib/posts/draft-entries';
import { createCachedLookups } from '@/lib/posts/post-readiness';
import { firstCommentCheck } from '@/lib/comments/first-comment-plan';
import { youtubeExtrasCheck } from '@/lib/platforms/youtube/extras-notice';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { readPostIds } from '@/lib/api-v1/post-ids-batch';
import { readPostDetails } from '@/lib/api-v1/read-posts';
import { MAX_BATCH_READ } from '@/lib/api-v1/batch-limits';

/**
 * `POST /api/v1/posts` — create one post per target account.
 *
 * Three decisions shape this route, and none of them match the first-party
 * `/api/posts/create` it shares a core with.
 *
 * **202, and never a synchronous publish.** Nothing in this codebase publishes
 * inline; "post now" is a Cloud Task with a zero delay. Blocking the response
 * until the platform answers — which the MCP `publish_post` tool does, polling
 * for 25 seconds — would hold a Cloud Run request slot open for the whole
 * wait. Poll `GET /api/v1/posts/{id}`.
 *
 * **Partial success is in the contract.** A target fails alone: X refusing a
 * 500-character body must not cancel the LinkedIn post beside it. So the body
 * always carries a per-target array, and the status code describes the batch,
 * not any one target.
 *
 * **Nothing is collapsed into a single error.** The first-party route folds a
 * total failure into one status and one sentence because compose and the MCP
 * tool parse those bodies. A developer gets the array instead, with the reason
 * on each target.
 *
 * Two body forms. `accounts` (+ `text`, `texts`, `media`, `options`) is the
 * original: one copy fanned out, options keyed by platform. `posts[]` is one
 * entry per post, built by the same draft builder the MCP tools use
 * (`draft-entries.ts`), so it takes hashtags, user tags, a Pinterest board,
 * per-post media and options, and variants (one account named twice).
 */

type Body = Record<string, unknown>;

/** What `postReadiness` needs about a created post, beside its id. */
type ReadinessSource = { platform: string; accountId: string; text: string; mediaUrls: string[]; platformMetadata: unknown; userTags?: unknown };

/** A `createPosts` target as a `post_result`, with what it still needs and its composer links. */
/**
 * `tiktok_privacy_required` as an API caller is told it. The dispatch guard's
 * sentence (`TIKTOK_PRIVACY_MESSAGE`) is written for the composer and MCP and
 * names no field, so a caller retried the same request. This one names the two
 * shapes that carry the owner's choices; the audience stays theirs per post.
 */
const TIKTOK_PRIVACY_API_MESSAGE =
  "TikTok will not take this post without an audience, and the account owner chooses it for each post, so the `accounts` form cannot send it. " +
  'Send it as a `posts[]` entry with the TikTok settings in that entry\'s `options` (sent without them, it answers `tiktok_choices_needed` with ' +
  "this account's choices to ask the owner), or create it as a draft and pass the owner's choices as `tiktokSettings` to " +
  'POST /api/v1/posts/{id}/publish or /schedule.';

async function resultRow(
  p: CreatePostsResult['posts'][number],
  workspaceId: string,
  source: ReadinessSource | null,
  lookups: ReturnType<typeof createCachedLookups>,
  firstCommentPlan: ReturnType<typeof firstCommentCheck>,
  youtubeExtras: ReturnType<typeof youtubeExtrasCheck>,
): Promise<PostResultRow> {
  const id = p.postId ?? null;
  const readiness =
    id && source ? await postReadiness({ ...source, postId: id, workspaceId, lookups }) : null;
  const planNotice = id && source ? await firstCommentPlan(source.platformMetadata, source.accountId) : null;
  // A YouTube upload's playlist or captions the publisher will skip (#3460).
  const extras = id && source ? await youtubeExtras(source.platform, source.platformMetadata, source.accountId) : null;
  return {
    ...(planNotice ?? {}),
    ...(extras ?? {}),
    object: 'post_result',
    id,
    accountId: p.accountId,
    platform: p.platform,
    // `accepted` — written, and a Cloud Task exists (or it is a draft).
    // `rejected` — refused before anything was written.
    // `failed` — written, but could not be dispatched.
    //
    // Internally the first is `queued`, but a draft is queued for nothing,
    // and an integrator reading `queued` on one assumes it will publish.
    // `duplicate` is MCP-only (`refuseDuplicates`); this route never asks for it.
    status: p.status === 'queued' ? 'accepted' : p.status === 'duplicate' ? 'rejected' : p.status,
    reason: p.reason ?? null,
    message: p.reason === 'tiktok_privacy_required' ? TIKTOK_PRIVACY_API_MESSAGE : (p.error ?? null),
    readiness,
    // Accepted, but held for a person to approve: not queued to publish yet.
    ...(p.pendingApproval ? { pendingApproval: true } : {}),
    // Near-duplicates on the same account from the last 30 days: a hint, never a refusal.
    ...(p.similarRecent ? { similarRecent: p.similarRecent } : {}),
    ...(id ? postResultLinks(workspaceId, id) : { editUrl: null, settingsUrl: null }),
  };
}

async function handlePost(request: NextRequest) {
  let ownerId: string | undefined;
  let idempotencyDocId: string | undefined;

  try {
    // No scope demanded here. Which one this request needs depends on whether
    // it is a draft, and that is in the body, which has not been read yet.
    const auth = await authenticateApiV1(request);
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;

    // On every answer, not only the 429. A client that can discover its budget
    // only by exhausting it will exhaust it.
    const headers = rateLimitHeaders(auth.rateLimit);

    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is the caller's
      // mistake, answered by the 400 below. Nothing here failed.
      .catch(() => null)) as Body | null;

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object.');
    }

    // The `posts[]` form: parsed here, checked by the draft builder below.
    const entryForm = body.posts !== undefined ? parsePostEntries(body) : null;
    if (entryForm && !entryForm.ok) {
      return apiError(400, 'invalid_request_error', entryForm.code, entryForm.message, entryForm.param);
    }

    const accounts = Array.isArray(body.accounts)
      ? body.accounts.filter((a): a is string => typeof a === 'string' && a.length > 0)
      : [];

    if (!entryForm && accounts.length === 0) {
      return apiError(
        400,
        'invalid_request_error',
        'accounts_required',
        '`accounts` must be a non-empty array of account ids. List them with GET /api/v1/accounts.',
        'accounts',
      );
    }
    if (accounts.length > MAX_TARGETS_PER_REQUEST) {
      return apiError(
        400,
        'invalid_request_error',
        'too_many_accounts',
        `A single request can target at most ${MAX_TARGETS_PER_REQUEST} accounts.`,
        'accounts',
      );
    }

    const isDraft = body.draft === true;

    if (body.text !== undefined && typeof body.text !== 'string') {
      return apiError(400, 'invalid_request_error', 'invalid_text', '`text` must be a string.', 'text');
    }
    const text = typeof body.text === 'string' ? body.text : '';

    let texts: Record<string, string> | undefined;
    if (body.texts !== undefined) {
      if (typeof body.texts !== 'object' || body.texts === null || Array.isArray(body.texts)) {
        return apiError(
          400,
          'invalid_request_error',
          'invalid_texts',
          '`texts` must be an object keyed by account id.',
          'texts',
        );
      }
      const entries = Object.entries(body.texts as Record<string, unknown>);
      const bad = entries.find(([, v]) => typeof v !== 'string');
      if (bad) {
        return apiError(
          400,
          'invalid_request_error',
          'invalid_texts',
          'Each value in `texts` must be a string.',
          `texts.${bad[0]}`,
        );
      }
      texts = Object.fromEntries(entries) as Record<string, string>;
    }

    let mediaUrls: string[] = [];
    if (body.media !== undefined) {
      if (!Array.isArray(body.media) || body.media.some(m => typeof m !== 'string')) {
        return apiError(
          400,
          'invalid_request_error',
          'invalid_media',
          '`media` must be an array of media ids or URLs.',
          'media',
        );
      }
      mediaUrls = body.media as string[];

      // Refused here rather than at publish time. The publishers only accept
      // Antwork-hosted media — `extractFirebaseStorageUrl` returns null for
      // anything else and the post fails — but they do that inside a Cloud
      // Task, hours later, after the post was written and the caller was told
      // it was accepted. Same rule as every other validation on this route:
      // reject the target before anything exists.
      // A media id is resolved once the workspace is known, below.
      const unreachable = mediaUrls.find(url => isMediaUrl(url) && !extractFirebaseStorageUrl(url));
      if (unreachable) {
        return apiError(
          400,
          'invalid_request_error',
          'media_not_hosted',
          `\`${unreachable}\` is not an Antwork media URL. Media must be uploaded to your library before it can be attached; an arbitrary external URL cannot be published.`,
          'media',
        );
      }
    }

    // No `scheduledFor` means now. A separate `publishNow` flag would let a
    // caller send both and mean two things at once.
    let scheduledDate: Date;
    let publishNow = false;

    if (body.scheduledFor === undefined || body.scheduledFor === null) {
      scheduledDate = new Date();
      publishNow = !isDraft;
    } else {
      if (typeof body.scheduledFor !== 'string') {
        return apiError(
          400,
          'invalid_request_error',
          'invalid_scheduled_for',
          '`scheduledFor` must be an ISO 8601 string.',
          'scheduledFor',
        );
      }
      scheduledDate = new Date(body.scheduledFor);
      if (Number.isNaN(scheduledDate.getTime())) {
        return apiError(
          400,
          'invalid_request_error',
          'invalid_scheduled_for',
          '`scheduledFor` is not a valid ISO 8601 date.',
          'scheduledFor',
        );
      }
      if (!isDraft && scheduledDate <= new Date()) {
        return apiError(
          400,
          'invalid_request_error',
          'scheduled_for_in_past',
          '`scheduledFor` must be in the future. Omit it to publish immediately.',
          'scheduledFor',
        );
      }
      // Free schedules up to 30 days ahead; paid plans any time. The key's
      // owner is the billing owner (API keys are minted per owner).
      if (!isDraft && (await isBeyondOwnerHorizon(scheduledDate, ownerId))) {
        const tooFar = scheduleTooFarDetails();
        return apiError(
          400,
          'invalid_request_error',
          'scheduled_for_too_far',
          `${tooFar.message} Upgrade to schedule any time: ${tooFar.upgradeUrl}`,
          'scheduledFor',
        );
      }
    }

    // One scope, matching what this request actually does. Drafting and sending
    // are separate permissions, as they are separate steps everywhere else in
    // this product: a `write` key can draft, and sending needs `publish`.
    //
    // This deliberately does NOT require both. Demanding `write` up front and
    // `publish` on top of it meant a key granted exactly `publish` could not
    // publish — which is nonsense on its face, contradicts the documented
    // "a key that can draft cannot send", and is the first thing a caller hits.
    const required: ApiKeyScope = isDraft ? 'write' : 'publish';
    if (!hasScope(auth.principal.scopes, required)) {
      return apiError(
        403,
        'permission_error',
        'insufficient_scope',
        isDraft
          ? 'Creating a draft needs the `write` scope.'
          : 'Creating a post that will be published needs the `publish` scope. Use `draft: true` to only create a draft.',
      );
    }

    const workspace = await resolveWorkspace(ownerId, body.workspaceId);
    if (!workspace.ok) {
      return apiError(400, 'invalid_request_error', workspace.code, workspace.message, 'workspaceId');
    }
    const workspaceId = workspace.workspaceId;
    const requestedCampaign = typeof body.campaignId === 'string' && body.campaignId ? body.campaignId : undefined;
    // One set of library reads for every readiness check in this request.
    const lookups = createCachedLookups();
    const firstCommentPlan = firstCommentCheck(workspaceId);
    const youtubeExtras = youtubeExtrasCheck(workspaceId);

    // Media named by library id becomes its URL, in place; an id that is not
    // in this workspace's library refuses the request.
    const unknownMedia = (missing: string[], param: string) =>
      apiError(
        400,
        'invalid_request_error',
        'media_not_found',
        `No media \`${missing[0]}\` in this workspace's library. List it with GET /api/v1/media.`,
        param,
        headers,
      );
    if (mediaUrls.length) {
      const resolvedMedia = await resolveMediaRefs(workspaceId, mediaUrls);
      if (!resolvedMedia.ok) return unknownMedia(resolvedMedia.missing, 'media');
      mediaUrls = resolvedMedia.urls;
    }

    // ── The `posts[]` form ──────────────────────────────────────────────────
    if (entryForm) {
      const { specs } = entryForm;
      for (const [i, spec] of specs.entries()) {
        if (!spec.mediaUrls?.length) continue;
        const resolvedMedia = await resolveMediaRefs(workspaceId, spec.mediaUrls);
        if (!resolvedMedia.ok) return unknownMedia(resolvedMedia.missing, `posts[${i}].media`);
        spec.mediaUrls = resolvedMedia.urls;
      }
      const notInLibrary = await assertLibraryMedia(workspaceId, specs.flatMap(s => s.mediaUrls ?? []));
      if (notInLibrary) {
        return apiError(
          400,
          'invalid_request_error',
          'media_not_in_library',
          `Every media URL must be a file in this workspace's media library (GET /api/v1/media lists them). Not in it: ${notInLibrary.notInLibrary.join(', ')}.`,
          'posts',
          headers,
        );
      }

      // Each post through the builder the MCP tools use: the account, hashtags
      // folded, tags resolved, the board, the settings, remembered settings.
      // A post it refuses fails alone.
      const ctx = createDraftContext(workspaceId);
      const accountDocs = await loadDraftAccounts(specs.map(s => s.accountId));
      const rows: Array<PostResultRow | null> = specs.map(() => null);
      const prepared: PreparedDraft[] = [];
      for (const [index, spec] of specs.entries()) {
        const account = accountDocs.get(spec.accountId);
        // A TikTok entry's `options` are the user's choices for this post,
        // checked against live creator info; without them, a post that is to
        // go out is refused with everything to ask (`tiktok_choices_needed`).
        const tiktok = await resolveTikTokEntry(spec, account, workspaceId, isDraft);
        if (tiktok && !tiktok.ok) {
          rows[index] = {
            ...rejectedRow(spec.accountId, 'tiktok', publicRefusalCode(tiktok.refusal), String(tiktok.refusal.message ?? tiktok.refusal.error)),
            ...(tiktok.refusal.tiktokChoices ? { tiktokChoices: tiktok.refusal.tiktokChoices as Record<string, unknown> } : {}),
            ...(tiktok.refusal.problems ? { problems: tiktok.refusal.problems as unknown[] } : {}),
          };
          continue;
        }
        const outcome = await prepareDraft(ctx, tiktok ? { ...spec, platformOptions: undefined } : spec, index, account, 'api');
        if (tiktok?.ok && tiktok.config && !('error' in outcome)) {
          const platformMetadata = { [spec.accountId]: tiktok.config };
          outcome.platformMetadata = platformMetadata;
          outcome.entry = { ...outcome.entry, platformMetadata };
        }
        if ('error' in outcome) {
          const platform = account && account.workspaceId === workspaceId ? String(account.platform ?? '') || null : null;
          rows[index] = rejectedRow(
            spec.accountId,
            platform,
            publicRefusalCode(outcome),
            String(outcome.message ?? outcome.error),
          );
          continue;
        }
        prepared.push(outcome);
      }

      const idem = await idempotencyGate(request, ownerId, body, headers);
      if (idem.response) return idem.response;
      idempotencyDocId = idem.docId;

      const campaignId = requestedCampaign ?? (specs.length > 1 ? mintCampaignId() : undefined);
      if (prepared.length) {
        const result = await createPosts({
          ownerId,
          workspaceId,
          entries: prepared.map(d => d.entry),
          requireResolvedAccount: true,
          content: { mediaUrls: [] },
          scheduledDate,
          isDraft,
          publishNow,
          status: isDraft ? 'draft' : 'scheduled',
          campaignId,
          createdVia: 'api',
          surface: 'api_create',
          resolved: resolvedTargetsFor(prepared),
          checkSimilar: true,
        });
        for (const [i, p] of result.posts.entries()) {
          const draft = prepared[i];
          const row = await resultRow(
            p,
            workspaceId,
            {
              platform: draft.platform,
              accountId: draft.entry.ref,
              text: draft.entry.text,
              mediaUrls: draft.entry.mediaUrls ?? [],
              platformMetadata: draft.platformMetadata,
              userTags: draft.userTags,
            },
            lookups,
            firstCommentPlan,
            youtubeExtras,
          );
          rows[draft.index] = draft.tagChecks?.length && row.status === 'accepted' ? { ...row, tagChecks: draft.tagChecks } : row;
        }
      }

      const answer = batchAnswer(rows.filter((r): r is PostResultRow => !!r), campaignId ?? null, 'posts');
      if (idempotencyDocId) await completeIdempotent(idempotencyDocId, answer);
      return NextResponse.json(answer.body, { status: answer.status, headers });
    }

    // ── The `accounts` form ─────────────────────────────────────────────────
    // Resolved here rather than inside `createPosts`, because `options` cannot
    // be validated without knowing each target's platform. The map is handed
    // down so the batch read happens once.
    const resolved = await resolveTargets(accounts, workspaceId);
    const targetList: ResolvedTarget[] = accounts
      .map(ref => resolved.get(ref))
      .filter((t): t is ResolvedTarget => !!t);

    // Every platform is on the API. TikTok's settings are the user's choices
    // for one post, so a top-level `options.tiktok` (shared by every TikTok
    // account named) is refused (`tiktok_settings_need_the_creator`); they go
    // per post, in the `posts[]` form or on /publish and /schedule. Here a
    // TikTok publish has none, and `createPosts` refuses it
    // (`tiktok_privacy_required`).
    const options = mapPlatformOptions(body.options, targetList);
    if (options.errors.length > 0) {
      return apiError(
        400,
        'invalid_request_error',
        options.errors.find(e => e.code)?.code ?? 'invalid_option',
        options.errors.map(e => `${e.param}: ${e.message}`).join('; '),
        options.errors[0].param,
      );
    }

    // A Pinterest board must be one of the account's own, checked against
    // Pinterest before anything is written. A wrong one fails that target
    // alone (`unknown_pinterest_board`).
    const refusedByRef = new Map<string, PostResultRow>();
    const boardTargets = targetList.filter(
      t => t.platform === 'pinterest' && t.accountId && options.platformMetadata[t.accountId]?.boardId,
    );
    if (boardTargets.length) {
      const ctx = createDraftContext(workspaceId);
      const docs = await loadDraftAccounts(boardTargets.map(t => t.accountId!));
      for (const target of boardTargets) {
        const account = docs.get(target.accountId!);
        const boardId = String(options.platformMetadata[target.accountId!].boardId);
        const problem = account ? await validateBoardChoice(ctx, account, boardId) : null;
        if (problem) {
          refusedByRef.set(
            target.ref,
            rejectedRow(target.accountId, target.platform, 'unknown_pinterest_board', `'${boardId}' is not a board on this Pinterest account.`),
          );
        }
      }
    }
    // A Slack channel (`options.slack.channel`, an id or #name) is resolved
    // against each Slack account's own channels: stored as `channelId`, or
    // that target alone is refused (`unknown_slack_channel`).
    const channelTargets = targetList.filter(
      t => t.platform === 'slack' && t.accountId && options.platformMetadata[t.accountId]?.channel,
    );
    if (channelTargets.length) {
      const docs = await loadDraftAccounts(channelTargets.map(t => t.accountId!));
      for (const target of channelTargets) {
        const own = options.platformMetadata[target.accountId!];
        const requested = String(own.channel);
        delete own.channel;
        const account = docs.get(target.accountId!);
        const resolved = account
          ? await resolveSlackChannelChoice(asSocialAccount(account), requested, 'api')
          : { error: 'unknown_slack_channel', message: `'${requested}' is not a channel on this Slack account.` };
        if ('error' in resolved) {
          refusedByRef.set(target.ref, rejectedRow(target.accountId, target.platform, 'unknown_slack_channel', String(resolved.message)));
        } else {
          own.channelId = resolved.channel.id;
          if (resolved.channel.name) own.channelName = resolved.channel.name;
        }
      }
    }
    // Everything else goes to `createPosts`, which refuses an id that is not a
    // connected account in this workspace (`requireResolvedAccount`), drafts
    // included: an API caller named that account, and a post written with
    // `accountId: null` could never publish.
    const candidates = accounts.filter(ref => !refusedByRef.has(ref));

    // Idempotency starts HERE, immediately before the only thing that writes.
    // Everything above is validation: deterministic, side-effect free, and
    // cheap to repeat. Recording those outcomes would mean a caller who fixed
    // their key rotation still could not retry a request that never created
    // anything. What must never happen twice is the create.
    const idem = await idempotencyGate(request, ownerId, body, headers);
    if (idem.response) return idem.response;
    idempotencyDocId = idem.docId;

    const result: CreatePostsResult | null = candidates.length
      ? await createPosts({
          ownerId,
          workspaceId,
          targets: candidates,
          requireResolvedAccount: true,
          content: { text, mediaUrls },
          texts,
          scheduledDate,
          isDraft,
          publishNow,
          status: isDraft ? 'draft' : 'scheduled',
          platformMetadata: Object.keys(options.platformMetadata).length ? options.platformMetadata : undefined,
          campaignId: requestedCampaign,
          createdVia: 'api',
          surface: 'api_create',
          resolved,
          checkSimilar: true,
        })
      : null;

    const created = [...(result?.posts ?? [])];
    // Caller order, refusals included, so the array lines up with `accounts`.
    const rows: PostResultRow[] = [];
    for (const ref of accounts) {
      const refused = refusedByRef.get(ref);
      if (refused) {
        rows.push(refused);
        continue;
      }
      const p = created.shift();
      if (!p) continue;
      const source =
        p.accountId && p.platform
          ? {
              platform: p.platform,
              accountId: p.accountId,
              text: texts?.[ref] ?? text,
              mediaUrls,
              platformMetadata: options.platformMetadata,
            }
          : null;
      rows.push(await resultRow(p, workspaceId, source, lookups, firstCommentPlan, youtubeExtras));
    }

    // Recorded even when it is the 400: the posts were created or refused, and
    // a retry must get the same answer rather than trying again.
    const answer = batchAnswer(rows, result?.campaignId ?? null, 'accounts');
    if (idempotencyDocId) await completeIdempotent(idempotencyDocId, answer);

    return NextResponse.json(answer.body, { status: answer.status, headers });
  } catch (error) {
    // Drop the lock, or the retry that correctly follows a 500 answers 409
    // until the key expires tomorrow.
    if (idempotencyDocId) await releaseIdempotent(idempotencyDocId);
    return apiServerError(error, 'api.v1.posts.create', ownerId);
  }
}

/**
 * The Idempotency-Key check, run immediately before the first write: a replay
 * or a conflict answers here, otherwise the key's record is opened.
 */
async function idempotencyGate(
  request: NextRequest,
  ownerId: string,
  body: Body,
  headers: Record<string, string>,
): Promise<{ response?: NextResponse; docId?: string }> {
  const idempotencyKey =
    request.headers.get('idempotency-key') ?? request.headers.get('x-request-id');
  if (!idempotencyKey) return {};

  const outcome = await beginIdempotent(ownerId, idempotencyKey, hashRequestBody(body));
  if (outcome.kind === 'replay') {
    return {
      response: NextResponse.json(outcome.response.body, { status: outcome.response.status, headers }),
    };
  }
  if (outcome.kind === 'in_flight') {
    return {
      response: apiError(
        409,
        'invalid_request_error',
        'idempotency_in_flight',
        'A request with this Idempotency-Key is still being processed. Retry shortly.',
        undefined,
        headers,
      ),
    };
  }
  if (outcome.kind === 'mismatch') {
    return {
      response: apiError(
        422,
        'invalid_request_error',
        'idempotency_key_reused',
        'This Idempotency-Key was already used for a different request body.',
        'Idempotency-Key',
        headers,
      ),
    };
  }
  return { docId: outcome.docId };
}

/**
 * `GET /api/v1/posts` — the recovery path, and the calendar.
 *
 * Without it the only way to reach a post is an id the create call returned
 * once, so a caller who lost a response has nothing: no listing, no search, no
 * way back. Every other read on this API exists because something upstream
 * hands you an id; this is the one that does not need one.
 *
 * Filters are the ones a Firestore index answers, and `listPosts` is where the
 * list of them lives: filtering in memory over a page would silently return
 * short pages. Anything else is `invalid_filter`. No text search, for the same
 * reason. Unfiltered, it stays what it always was: every post the owner has,
 * newest first.
 */
/** Rows per bucket with `attention=true`, as MCP's `ATTENTION_PER_BUCKET`; `attentionCounts` has the totals. */
const ATTENTION_DEFAULT_PER_BUCKET = 5;
/** List filters that mean nothing to the fixed attention buckets. */
const ATTENTION_EXCLUSIVE = ['status', 'accountId', 'campaignId', 'from', 'to', 'updatedSince', 'cursor'] as const;
/** What `ids` does not combine with: it already names the posts. */
const IDS_EXCLUSIVE = [...ATTENTION_EXCLUSIVE, 'attention', 'workspaceId', 'limit'] as const;

async function handleGet(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const url = new URL(request.url);
    const q = (name: string) => url.searchParams.get(name) || undefined;
    const status = q('status');
    const rawLimit = url.searchParams.get('limit');

    // `ids=a,b,c`: those posts, each as GET /posts/{id} answers it. MCP
    // `get_post(post_ids=…)`, so a client polling a batch reads it in one
    // request instead of one per post (#3096).
    if (url.searchParams.has('ids')) {
      const mixed = IDS_EXCLUSIVE.find((name) => url.searchParams.has(name));
      if (mixed) {
        return apiError(
          400,
          'invalid_request_error',
          'invalid_filter',
          `\`ids\` names the posts to read; \`${mixed}\` does not combine with it.`,
          mixed,
          headers,
        );
      }
      const ids = readPostIds(url.searchParams.get('ids'), MAX_BATCH_READ, 'ids');
      if (!ids.ok) {
        return apiError(400, 'invalid_request_error', ids.code === 'too_many_posts' ? 'too_many_posts' : 'invalid_filter', ids.message, 'ids', headers);
      }
      const read = await readPostDetails(ownerId, ids.ids);
      return NextResponse.json({ object: 'list', posts: read.posts, nextCursor: null, notFound: read.notFound }, { headers });
    }

    // `attention=true`: what needs a person, in one call. MCP
    // `list_posts(attention=true)`, the same `agentAttention` (four indexed
    // queries and four counts), so a client stops listing once per status.
    const rawAttention = url.searchParams.get('attention');
    if (rawAttention !== null && rawAttention !== 'true' && rawAttention !== 'false') {
      return apiError(400, 'invalid_request_error', 'invalid_filter', '`attention` must be `true` or `false`.', 'attention', headers);
    }
    if (rawAttention === 'true') {
      const mixed = ATTENTION_EXCLUSIVE.find((name) => url.searchParams.has(name));
      if (mixed) {
        return apiError(
          400,
          'invalid_request_error',
          'invalid_filter',
          `\`attention=true\` answers fixed buckets; \`${mixed}\` does not combine with it.`,
          mixed,
          headers,
        );
      }
      let perBucket = ATTENTION_DEFAULT_PER_BUCKET;
      if (rawLimit !== null) {
        perBucket = Number(rawLimit);
        if (!Number.isInteger(perBucket) || perBucket < 1 || perBucket > ATTENTION_MAX_PER_BUCKET) {
          return apiError(
            400,
            'invalid_request_error',
            'invalid_limit',
            `With \`attention=true\`, \`limit\` is posts per bucket: an integer between 1 and ${ATTENTION_MAX_PER_BUCKET}.`,
            'limit',
            headers,
          );
        }
      }
      const workspace = await resolveWorkspace(ownerId, q('workspaceId'));
      if (!workspace.ok) {
        return apiError(
          workspace.code === 'workspace_not_found' ? 404 : 400,
          'invalid_request_error',
          workspace.code,
          workspace.message,
          'workspaceId',
          headers,
        );
      }
      const view = await agentAttention({ workspaceId: workspace.workspaceId, perBucket });
      return NextResponse.json({ object: 'post_attention', workspaceId: workspace.workspaceId, ...view }, { headers });
    }

    if (status && !(POST_STATUSES as readonly string[]).includes(status)) {
      return apiError(
        400,
        'invalid_request_error',
        'invalid_status',
        `\`status\` must be one of: ${POST_STATUSES.join(', ')}.`,
        'status',
        headers,
      );
    }

    let limit = DEFAULT_PAGE_SIZE;
    if (rawLimit !== null) {
      const parsed = Number(rawLimit);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_PAGE_SIZE) {
        return apiError(
          400,
          'invalid_request_error',
          'invalid_limit',
          `\`limit\` must be an integer between 1 and ${MAX_PAGE_SIZE}.`,
          'limit',
          headers,
        );
      }
      limit = parsed;
    }

    const filters: ListPostsFilters = {
      status,
      workspaceId: q('workspaceId'),
      accountId: q('accountId'),
      campaignId: q('campaignId'),
    };
    for (const name of ['from', 'to', 'updatedSince'] as const) {
      const raw = q(name);
      if (raw === undefined) continue;
      const date = new Date(raw);
      if (Number.isNaN(date.getTime())) {
        return apiError(
          400,
          'invalid_request_error',
          'invalid_filter',
          `\`${name}\` is not a valid ISO 8601 date.`,
          name,
          headers,
        );
      }
      filters[name] = date;
    }

    const result = await listPosts({ ownerId, filters, limit, cursor: q('cursor') });
    if (!result.ok) {
      // A workspace or account that is not the caller's is a 404, as on every
      // other read; the rest are a malformed request.
      const status404 = result.code === 'workspace_not_found' || result.code === 'account_not_found';
      return apiError(status404 ? 404 : 400, 'invalid_request_error', result.code, result.message, result.param, headers);
    }

    const names = await clientLinkNames(result.posts.map((r) => r.data));
    const posts = result.posts.map((r) => serializePost(r.id, r.data, names));
    return NextResponse.json({ object: 'list', posts, nextCursor: result.nextCursor }, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.list', ownerId);
  }
}

/**
 * `PATCH /api/v1/posts` `{updates: [{postId, ...}]}` — change several posts,
 * each its own way.
 *
 * MCP `update_post(updates=…)`: every entry is `PATCH /api/v1/posts/{id}` for
 * that post (`planPatch`), answered alone, at most 50. Entries that move
 * scheduled posts run in the batch's order and are held to its final layout
 * (`updatePosts`), so a queue can be retimed in one request. One request
 * against the rate limit.
 *
 * `write`; an entry that moves a scheduled post or changes a live one also
 * needs `publish`, and is refused on its own row without it. The whole call
 * runs under the `Idempotency-Key`, because an entry's `newBoardName` creates
 * a Pinterest board.
 */
async function handlePatch(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const scopes = auth.principal.scopes;

    const body = (await request
      .json()
      // error-reporting: log-only — a batch edit with no readable body names
      // no posts: refused as invalid_body, nothing changed.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object: `{"updates": [{"postId": "...", ...}]}`.', undefined, headers);
    }
    const read = readUpdateEntries(body);
    if (!read.ok) return apiError(400, 'invalid_request_error', read.code, read.message, read.param, headers);

    return await withIdempotency(request, ownerId, { action: 'update_batch', ...body }, headers, () => updatePosts(read.entries, ownerId!, scopes));
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.update_batch', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/posts', handlePost);
export const GET = withApiRequestAnalytics('GET /v1/posts', handleGet);
export const PATCH = withApiRequestAnalytics('PATCH /v1/posts', handlePatch);
