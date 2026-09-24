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
  type ResolvedTarget,
} from '@/lib/posts/create-posts';
import { isPublicApiPlatform, mapPlatformOptions } from '@/lib/platforms/common/platform-options';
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
 */

type Body = Record<string, unknown>;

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

    const accounts = Array.isArray(body.accounts)
      ? body.accounts.filter((a): a is string => typeof a === 'string' && a.length > 0)
      : [];

    if (accounts.length === 0) {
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

    // Resolved here rather than inside `createPosts`, because `options` cannot
    // be validated without knowing each target's platform. The map is handed
    // down so the batch read happens once.
    const resolved = await resolveTargets(accounts, workspace.workspaceId);
    const targetList: ResolvedTarget[] = accounts
      .map(ref => resolved.get(ref))
      .filter((t): t is ResolvedTarget => !!t);

    // An account id that resolves to nothing is refused here, for drafts too.
    //
    // `createPosts` skips its whole validation block when `isDraft`, which is
    // right for the composer — someone saving a half-finished draft has not
    // necessarily picked an account yet. It is wrong for an API caller who
    // named one explicitly: the post was written with `accountId: null`,
    // reported back as `queued`, and could never publish. Not a failure later,
    // an orphan forever.
    //
    // Done in the route rather than in `createPosts` so the composer and the
    // MCP tools keep the behaviour they were built on.
    // Read from `accounts`, not from `targetList`: a ref the resolver returns
    // no entry for at all is dropped when building that list, so checking it
    // there would let exactly the unknown ids through.
    const unresolved = accounts.filter(ref => !resolved.get(ref)?.platform);

    // A connected account on a platform the API does not publish to yet is
    // refused per target, like an unresolved one. `PLATFORM_OPTIONS` is the
    // list: a platform is on the API when it is there, because that is where
    // its settings are accepted. TikTok cannot publish without a privacy
    // level, which the API has no way to take, so letting it through meant a
    // `202` for a post that was certain to fail hours later.
    const unavailable = accounts.filter(ref => {
      const platform = resolved.get(ref)?.platform;
      return !!platform && !isPublicApiPlatform(platform);
    });
    const bound = accounts.filter(ref => !unresolved.includes(ref) && !unavailable.includes(ref));

    const refused = [
      ...unresolved.map(ref => [ref, {
        object: 'post_result' as const,
        id: null,
        accountId: null,
        platform: null,
        status: 'rejected' as const,
        reason: 'account_unresolved' as const,
        message: 'This account is not connected to this workspace',
      }] as const),
      ...unavailable.map(ref => {
        const target = resolved.get(ref)!;
        return [ref, {
          object: 'post_result' as const,
          id: null,
          accountId: target.accountId,
          platform: target.platform,
          status: 'rejected' as const,
          reason: 'platform_not_available' as const,
          message: `${target.platform} is not available through the API yet`,
        }] as const;
      }),
    ];
    const refusedByRef = new Map<string, (typeof refused)[number][1]>(refused);

    if (bound.length === 0) {
      const onlyUnavailable = unresolved.length === 0;
      return NextResponse.json(
        {
          error: {
            type: 'invalid_request_error',
            code: onlyUnavailable ? 'platform_not_available' : 'account_unresolved',
            message: onlyUnavailable
              ? 'None of these accounts are on a platform the API publishes to yet.'
              : 'None of these accounts can be posted to through the API.',
            param: 'accounts',
          },
          object: 'post_batch',
          campaignId: null,
          posts: accounts.map(ref => refusedByRef.get(ref)),
        },
        { status: 400, headers },
      );
    }

    const options = mapPlatformOptions(body.options, targetList);
    if (options.errors.length > 0) {
      return apiError(
        400,
        'invalid_request_error',
        'invalid_option',
        options.errors.map(e => `${e.param}: ${e.message}`).join('; '),
        options.errors[0].param,
      );
    }

    // Idempotency starts HERE, immediately before the only thing that writes.
    // Everything above is validation: deterministic, side-effect free, and
    // cheap to repeat. Recording those outcomes would mean a caller who fixed
    // their key rotation still could not retry a request that never created
    // anything. What must never happen twice is the create.
    const idempotencyKey =
      request.headers.get('idempotency-key') ?? request.headers.get('x-request-id');

    if (idempotencyKey) {
      const outcome = await beginIdempotent(ownerId, idempotencyKey, hashRequestBody(body));

      if (outcome.kind === 'replay') {
        return NextResponse.json(outcome.response.body, {
          status: outcome.response.status,
          headers,
        });
      }
      if (outcome.kind === 'in_flight') {
        return apiError(
          409,
          'invalid_request_error',
          'idempotency_in_flight',
          'A request with this Idempotency-Key is still being processed. Retry shortly.',
          undefined,
          headers,
        );
      }
      if (outcome.kind === 'mismatch') {
        return apiError(
          422,
          'invalid_request_error',
          'idempotency_key_reused',
          'This Idempotency-Key was already used for a different request body.',
          'Idempotency-Key',
          headers,
        );
      }
      idempotencyDocId = outcome.docId;
    }

    const result = await createPosts({
      ownerId,
      workspaceId: workspace.workspaceId,
      targets: bound,
      content: { text, mediaUrls },
      texts,
      scheduledDate,
      isDraft,
      publishNow,
      status: isDraft ? 'draft' : 'scheduled',
      platformMetadata: Object.keys(options.platformMetadata).length ? options.platformMetadata : undefined,
      campaignId: typeof body.campaignId === 'string' && body.campaignId ? body.campaignId : undefined,
      createdVia: 'api',
      surface: 'api_create',
      resolved,
    });

    const posts = result.posts.map(p => ({
      object: 'post_result' as const,
      id: p.postId ?? null,
      accountId: p.accountId,
      platform: p.platform,
      // `accepted` — written, and a Cloud Task exists (or it is a draft).
      // `rejected` — refused before anything was written.
      // `failed` — written, but could not be dispatched.
      //
      // Internally the first is `queued`, but a draft is queued for nothing,
      // and an integrator reading `queued` on one assumes it will publish.
      status: p.status === 'queued' ? ('accepted' as const) : p.status,
      reason: p.reason ?? null,
      message: p.error ?? null,
    }));

    // Caller order, refusals included, so the array lines up with `accounts`.
    const ordered = accounts.map(ref => refusedByRef.get(ref) ?? posts.shift()).filter(Boolean);

    const body202 = {
      object: 'post_batch' as const,
      campaignId: result.campaignId ?? null,
      posts: ordered,
    };

    // Nothing was accepted. The array still ships, because the reason is on
    // each target and a bare error would throw it away.
    const first = result.posts.find(p => p.status !== 'queued');
    const answer =
      result.queued.length === 0
        ? {
            status: 400,
            body: {
              error: {
                type: 'invalid_request_error',
                code: first?.reason ?? 'no_targets_accepted',
                message: first?.error ?? 'No target account accepted this post.',
                param: 'accounts',
              },
              ...body202,
            },
          }
        : { status: 202, body: body202 };

    // Recorded even when it is the 400: the posts were created or refused, and
    // a retry must get the same answer rather than trying again.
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
