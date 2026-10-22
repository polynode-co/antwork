import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { hasScope, type ApiKeyScope } from '@/lib/api-keys/types';
import {
  createPosts,
  isBeyondScheduleHorizon,
  resolveTargets,
  MAX_SCHEDULE_DAYS,
  type CreatePostsResult,
  type ResolvedTarget,
} from '@/lib/posts/create-posts';
import { mapPlatformOptions } from '@/lib/api-v1/options';
import { extractFirebaseStorageUrl } from '@/lib/platforms/common/media-specs';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp, FieldPath } from 'firebase-admin/firestore';
import { serializePost } from '@/lib/api-v1/serialize';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  MAX_TARGETS_PER_REQUEST,
  POST_STATUSES,
} from '@/lib/api-v1/constants';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import {
  beginIdempotent,
  completeIdempotent,
  hashRequestBody,
  releaseIdempotent,
} from '@/lib/api-v1/idempotency';
import { parsePostEntries } from '@/lib/api-v1/post-entries';
import { postReadiness, postResultLinks, type PostReadiness } from '@/lib/api-v1/post-result';
import { publicRefusalCode } from '@/lib/api-v1/refusal-codes';
import { assertLibraryMedia, createDraftContext, validateBoardChoice } from '@/lib/posts/draft-input';
import {
  loadDraftAccounts,
  mintCampaignId,
  prepareDraft,
  resolvedTargetsFor,
  type PreparedDraft,
} from '@/lib/posts/draft-entries';
import { createCachedLookups } from '@/lib/posts/post-readiness';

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

/** One target's line in the answer, in caller order. */
interface PostResultRow {
  object: 'post_result';
  id: string | null;
  accountId: string | null;
  platform: string | null;
  status: 'accepted' | 'rejected' | 'failed';
  reason: string | null;
  message: string | null;
  readiness: PostReadiness | null;
  editUrl: string | null;
  settingsUrl: string | null;
}

/** What `postReadiness` needs about a created post, beside its id. */
type ReadinessSource = { platform: string; accountId: string; text: string; mediaUrls: string[]; platformMetadata: unknown; userTags?: unknown };

const rejectedRow = (accountId: string | null, platform: string | null, reason: string, message: string): PostResultRow => ({
  object: 'post_result',
  id: null,
  accountId,
  platform,
  status: 'rejected',
  reason,
  message,
  readiness: null,
  editUrl: null,
  settingsUrl: null,
});

/** A `createPosts` target as a `post_result`, with what it still needs and its composer links. */
async function resultRow(
  p: CreatePostsResult['posts'][number],
  workspaceId: string,
  source: ReadinessSource | null,
  lookups: ReturnType<typeof createCachedLookups>,
): Promise<PostResultRow> {
  const id = p.postId ?? null;
  const readiness =
    id && source ? await postReadiness({ ...source, postId: id, workspaceId, lookups }) : null;
  return {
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
    status: p.status === 'queued' ? 'accepted' : p.status,
    reason: p.reason ?? null,
    message: p.error ?? null,
    readiness,
    ...(id ? postResultLinks(workspaceId, id) : { editUrl: null, settingsUrl: null }),
  };
}

/**
 * The batch answer. Nothing accepted is a 400 that still carries the array,
 * because the reason is on each target and a bare error would throw it away.
 * When no account could be bound at all the answer is about the accounts, as
 * it always was; otherwise it is the first bound target's reason.
 */
function batchAnswer(rows: PostResultRow[], campaignId: string | null, param: 'accounts' | 'posts') {
  const body202 = { object: 'post_batch' as const, campaignId, posts: rows };
  if (rows.some(r => r.status === 'accepted')) return { status: 202, body: body202 };
  const unresolvedOnly = rows.every(r => r.status === 'rejected' && r.reason === 'account_unresolved');
  const first = rows.find(r => r.reason !== 'account_unresolved');
  return {
    status: 400,
    body: {
      error: unresolvedOnly
        ? {
            type: 'invalid_request_error',
            code: 'account_unresolved',
            message: 'None of these accounts can be posted to through the API.',
            param,
          }
        : {
            type: 'invalid_request_error',
            code: first?.reason ?? 'no_targets_accepted',
            message: first?.message ?? 'No target account accepted this post.',
            param,
          },
      ...body202,
    },
  };
}

export async function POST(request: NextRequest) {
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
          '`media` must be an array of URLs.',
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
      const unreachable = mediaUrls.find(url => !extractFirebaseStorageUrl(url));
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
      if (!isDraft && isBeyondScheduleHorizon(scheduledDate)) {
        const max = new Date();
        max.setDate(max.getDate() + MAX_SCHEDULE_DAYS);
        return apiError(
          400,
          'invalid_request_error',
          'scheduled_for_too_far',
          `Posts can be scheduled at most ${MAX_SCHEDULE_DAYS} days ahead. The latest accepted time is ${max.toISOString()}.`,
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

    // ── The `posts[]` form ──────────────────────────────────────────────────
    if (entryForm) {
      const { specs } = entryForm;
      const notInLibrary = await assertLibraryMedia(workspaceId, specs.flatMap(s => s.mediaUrls ?? []));
      if (notInLibrary) {
        return apiError(
          400,
          'invalid_request_error',
          'media_not_in_library',
          "Every media URL must be a file in this workspace's media library.",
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
        const outcome = await prepareDraft(ctx, spec, index, account, 'api');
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
        });
        for (const [i, p] of result.posts.entries()) {
          const draft = prepared[i];
          rows[draft.index] = await resultRow(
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
          );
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

    // Every platform is on the API. TikTok's settings are the owner's to
    // choose, so `options.tiktok` is refused (`tiktok_settings_need_the_creator`)
    // and a TikTok post can only be a draft until they do: `createPosts`
    // refuses a TikTok publish without an audience (`tiktok_privacy_required`).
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
      rows.push(await resultRow(p, workspaceId, source, lookups));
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
 * `GET /api/v1/posts` — the recovery path.
 *
 * Without it the only way to reach a post is an id the create call returned
 * once, so a caller who lost a response has nothing: no listing, no search, no
 * way back. Every other read on this API exists because something upstream
 * hands you an id; this is the one that does not need one.
 *
 * Two filters, both index-backed, and deliberately no more. Filtering in
 * memory over a page would silently return short pages, and an equality filter
 * per field means a composite index per combination — which is how a query
 * surface becomes an index-drift problem (`project_firestore_deploy_index_drift`).
 */
export async function GET(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const url = new URL(request.url);
    const status = url.searchParams.get('status');
    const rawLimit = url.searchParams.get('limit');
    const cursor = url.searchParams.get('cursor');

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

    let query = getAdminDb()
      .collection('posts')
      .where('ownerId', '==', ownerId) as FirebaseFirestore.Query;
    if (status) query = query.where('status', '==', status);
    // Only posts whose `createdAt` is a real Timestamp. Firestore orders by
    // TYPE before value, and a range filter matches only its own type, so this
    // one line is what keeps the order honest. Without it, prd posts carrying
    // a non-Timestamp `createdAt` sorted ahead of every real one on a `desc`
    // query: a post created a second ago was not on page 1, and a page that
    // ended on one of them encoded `millis = 0` in its cursor, so page 2 came
    // back empty. It uses the same (ownerId, [status,] createdAt) indexes.
    query = query.where('createdAt', '>', Timestamp.fromMillis(0));
    // Both orderBy constraints are explicit because the cursor carries two
    // values. Firestore appends `__name__` implicitly for ordering, but NOT
    // for cursor arity: `startAfter(ts, id)` against a single declared
    // orderBy is rejected with "Too many cursor values specified", which is a
    // runtime failure a mocked Firestore cannot reproduce.
    //
    // `desc` on both matches the implicit `__name__` direction of the
    // composite indexes in `firestore.indexes.json`, so no new index is needed.
    query = query
      .orderBy('createdAt', 'desc')
      .orderBy(FieldPath.documentId(), 'desc');

    if (cursor) {
      const decoded = decodeCursor(cursor);
      if (!decoded) {
        return apiError(
          400,
          'invalid_request_error',
          'invalid_cursor',
          '`cursor` is not a cursor this API issued. Use the `nextCursor` from the previous page.',
          'cursor',
          headers,
        );
      }
      query = query.startAfter(Timestamp.fromMillis(decoded.millis), decoded.id);
    }

    // One extra row, to know whether there is a next page without a count.
    const snap = await query.limit(limit + 1).get();
    const rows = snap.docs.slice(0, limit);
    const hasMore = snap.docs.length > limit;

    const posts = rows
      .map(d => ({ id: d.id, data: d.data() as Record<string, unknown> }))
      // Soft-deleted posts survive for analytics and are not the caller's.
      .filter(r => !r.data.deletedAt)
      .map(r => serializePost(r.id, r.data));

    const last = rows[rows.length - 1];
    const nextCursor = hasMore && last ? encodeCursor(last) : null;

    return NextResponse.json({ object: 'list', posts, nextCursor }, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.list', ownerId);
  }
}


/**
 * Opaque, and it has to carry the document id as well as the timestamp.
 *
 * Two posts created in the same millisecond are not rare on a fan-out — they
 * are written in one loop — and a cursor on the timestamp alone would either
 * skip one or repeat it forever.
 */
function encodeCursor(doc: FirebaseFirestore.QueryDocumentSnapshot): string {
  const createdAt = doc.get('createdAt') as { toMillis?: () => number } | undefined;
  const millis = typeof createdAt?.toMillis === 'function' ? createdAt.toMillis() : 0;
  return Buffer.from(`${millis}:${doc.id}`).toString('base64url');
}

function decodeCursor(cursor: string): { millis: number; id: string } | null {
  try {
    const [millis, id] = Buffer.from(cursor, 'base64url').toString('utf8').split(':');
    const parsed = Number(millis);
    if (!id || !Number.isFinite(parsed)) return null;
    return { millis: parsed, id };
  } catch {
    // error-reporting: log-only — a malformed cursor is the caller's, and is
    // answered with the 400 above.
    return null;
  }
}
