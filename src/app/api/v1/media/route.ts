import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { serializeMedia } from '@/lib/api-v1/serialize';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@/lib/api-v1/constants';
import { MEDIA_TYPES, getMedia, listMediaPage, normalizeMediaType } from '@/lib/media/library';
import { withIdempotency } from '@/lib/api-v1/idempotency';
import { ingestFailureAnswer } from '@/lib/api-v1/ingest-errors';
import { loadOwnPost } from '@/lib/api-v1/send';
import { ingestUrl } from '@/lib/media/ingest-url';
import { attachMedia } from '@/lib/posts/attach-media';
import { rateLimit } from '@/lib/rate-limit';

/** Posts one upload attaches to, as the agent's upload ticket (`MAX_TICKET_POSTS`). */
const MAX_ATTACH_POSTS = 20;

/** URL ingests per key per ten minutes, as the agent's `url_fetch_limiter` per user. */
const URL_INGEST_PER_WINDOW = 20;
const URL_INGEST_WINDOW_MS = 10 * 60 * 1000;

/**
 * `GET /api/v1/media` — the workspace media library, newest first.
 *
 * The files a post's `media` may name: the same library the web media page
 * and MCP `list_media` read, through `src/lib/media/library.ts`.
 */
export async function GET(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const params = new URL(request.url).searchParams;

    const workspace = await resolveWorkspace(ownerId, params.get('workspaceId') || undefined);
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

    const rawType = params.get('type');
    const type = rawType ? normalizeMediaType(rawType) : undefined;
    if (rawType && !type) {
      return apiError(
        400,
        'invalid_request_error',
        'invalid_filter',
        `\`type\` must be one of: ${MEDIA_TYPES.join(', ')}.`,
        'type',
        headers,
      );
    }

    let limit = DEFAULT_PAGE_SIZE;
    const rawLimit = params.get('limit');
    if (rawLimit !== null) {
      limit = Number(rawLimit);
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
        return apiError(
          400,
          'invalid_request_error',
          'invalid_limit',
          `\`limit\` must be an integer between 1 and ${MAX_PAGE_SIZE}.`,
          'limit',
          headers,
        );
      }
    }

    const page = await listMediaPage({
      workspaceId: workspace.workspaceId,
      type: type ?? undefined,
      limit,
      cursor: params.get('cursor'),
    });
    if ('error' in page) {
      return apiError(
        400,
        'invalid_request_error',
        'invalid_cursor',
        '`cursor` is not a cursor this API issued. Use the `nextCursor` from the previous page.',
        'cursor',
        headers,
      );
    }

    return NextResponse.json(
      { object: 'list', media: page.items.map((m) => serializeMedia(m.id, m.data)), nextCursor: page.nextCursor },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.media.list', ownerId);
  }
}

/**
 * `POST /api/v1/media` — add a file to the workspace media library.
 *
 * `{url}`: the server fetches the link and stores it, through `ingestUrl`
 * (`src/lib/media/ingest-url.ts`), the store MCP `add_media(url=…)` uses once
 * its switch is on. SSRF-safe (public http(s) hosts on the default port, each
 * redirect re-checked), the type read from the bytes, images up to 10 MB and
 * video or PDF up to the link cap. Each failure carries the code
 * `add_media(url=…)` gives it.
 *
 * `attachToPostIds` appends the file to those posts, as `add_media` does
 * (`attachMedia`, append mode); a published one is listed in `notAttached`.
 *
 * Needs the `media` scope. A link fetch is costly for us and for the host, so
 * each key gets its own limit (20 per 10 minutes, `url_ingest_rate_limited`)
 * on top of the API's. Honours `Idempotency-Key`: a retry stores nothing twice.
 */
export async function POST(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'media' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is the caller's
      // mistake, answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object: `{"url": "https://..."}`.', undefined, headers);
    }
    if (typeof body.url !== 'string' || !body.url.trim()) {
      return apiError(400, 'invalid_request_error', 'invalid_body', '`url` must be the public link to the file.', 'url', headers);
    }
    const sourceUrl = body.url.trim();
    const attachTo = body.attachToPostIds;
    if (
      attachTo !== undefined &&
      !(Array.isArray(attachTo) && attachTo.length <= MAX_ATTACH_POSTS && attachTo.every((p) => typeof p === 'string' && p))
    ) {
      return apiError(
        400,
        'invalid_request_error',
        'invalid_body',
        `\`attachToPostIds\` must be an array of at most ${MAX_ATTACH_POSTS} post ids.`,
        'attachToPostIds',
        headers,
      );
    }
    const postIds = Array.from(new Set((attachTo as string[] | undefined) ?? []));

    const workspace = await resolveWorkspace(ownerId, body.workspaceId);
    if (!workspace.ok) {
      return apiError(400, 'invalid_request_error', workspace.code, workspace.message, 'workspaceId', headers);
    }
    const workspaceId = workspace.workspaceId;
    for (const postId of postIds) {
      const snap = await loadOwnPost(postId, ownerId);
      if (!snap || snap.data()?.workspaceId !== workspaceId) {
        return apiError(
          404,
          'invalid_request_error',
          'post_not_found',
          `No post \`${postId}\` in this workspace.`,
          'attachToPostIds',
          headers,
        );
      }
    }

    const limited = rateLimit(`api-v1-url-ingest:${auth.principal.keyId}`, URL_INGEST_PER_WINDOW, URL_INGEST_WINDOW_MS);
    if (!limited.allowed) {
      return apiError(
        429,
        'rate_limit_error',
        'url_ingest_rate_limited',
        `Too many URL uploads with this key: at most ${URL_INGEST_PER_WINDOW} per 10 minutes. Retry in ${limited.retryAfterSeconds}s.`,
        undefined,
        { ...headers, 'Retry-After': String(limited.retryAfterSeconds) },
      );
    }

    return await withIdempotency(request, ownerId, { action: 'media', ...body }, headers, async () => {
      const outcome = await ingestUrl({ workspaceId, userId: ownerId!, sourceUrl });
      if (!outcome.ok) {
        // error-reporting: log-only — the caller's link (the store failure was
        // reported inside `ingestUrl`).
        const { status, code, message } = ingestFailureAnswer(outcome.failure);
        return {
          status,
          body: { error: { type: status === 500 ? 'api_error' : 'invalid_request_error', code, message, param: 'url' } },
        };
      }
      const { media } = outcome;
      const attached = postIds.length
        ? await attachMedia({ postIds, urls: [media.url], mode: 'append', actorId: ownerId!, workspaceId })
        : null;
      const stored = (await getMedia(media.mediaId)) ?? { workspaceId, url: media.url, type: media.type };
      return {
        status: 201,
        body: {
          ...serializeMedia(media.mediaId, stored),
          ...(attached && attached.ok ? { attached: attached.attached, notAttached: attached.notAttached } : {}),
        },
      };
    });
  } catch (error) {
    return apiServerError(error, 'api.v1.media.create', ownerId);
  }
}
