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
import { rateLimit, releaseRateLimit } from '@/lib/rate-limit';
import { URL_INGEST_PER_WINDOW, URL_INGEST_WINDOW_MS } from '@/lib/api-v1/constants';
import { formatUploadCap } from '@/lib/media/upload-limits';
import { MAX_TICKET_POSTS, UPLOAD_MIME_TYPES, mintUploadTicket, uploadCapForMime } from '@/lib/media/upload-ticket';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { checkMediaStorage } from '@/lib/media/storage-limit';

/** Posts one upload attaches to, as the agent's upload ticket. */
const MAX_ATTACH_POSTS = MAX_TICKET_POSTS;

/** `upload: {filename, mimeType, size}`, checked against the endpoint's types and caps before an address is issued. */
function parseUpload(
  value: unknown,
): { ok: true; cap: number } | { ok: false; code: string; message: string; param: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, code: 'invalid_body', message: '`upload` must be `{filename, mimeType, size}`.', param: 'upload' };
  }
  const { filename, mimeType, size } = value as Record<string, unknown>;
  if (typeof filename !== 'string' || !filename.trim() || filename.length > 255) {
    return { ok: false, code: 'invalid_body', message: '`upload.filename` must be the file\'s name.', param: 'upload.filename' };
  }
  const cap = typeof mimeType === 'string' ? uploadCapForMime(mimeType) : null;
  if (!cap) {
    return {
      ok: false,
      code: 'unsupported_type',
      message: `\`upload.mimeType\` must be one of: ${UPLOAD_MIME_TYPES.join(', ')}.`,
      param: 'upload.mimeType',
    };
  }
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) {
    return { ok: false, code: 'invalid_body', message: '`upload.size` must be the file\'s size in bytes.', param: 'upload.size' };
  }
  if (size > cap) {
    return { ok: false, code: 'too_large', message: `The limit for ${mimeType} is ${formatUploadCap(cap)}.`, param: 'upload.size' };
  }
  return { ok: true, cap };
}


/**
 * `GET /api/v1/media` — the workspace media library, newest first.
 *
 * The files a post's `media` may name: the same library the web media page
 * and MCP `list_media` read, through `src/lib/media/library.ts`.
 */
async function handleGet(request: NextRequest) {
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
 * `{upload: {filename, mimeType, size}}`: a file the caller holds. The answer
 * is a one-time `uploadUrl` on the agent's `PUT /uploads/{ticket}` (10 minutes
 * to start, one use), the same endpoint MCP `add_media(upload=…)` hands out:
 * one `PUT` of the bytes stores the file, adds it to the library and attaches
 * it, and its JSON answer carries the `mediaId`. Up to 1 GB for video and PDF,
 * and the bytes never pass through this service.
 *
 * `attachToPostIds` appends the file to those posts, as `add_media` does
 * (`attachMedia`, append mode); a published one is listed in `notAttached`.
 *
 * Either way a file that would take the workspace owner's media storage past
 * their plan's limit (`storage-limit.ts`) is refused before it is stored:
 * `storage_limit_reached`, 402. For `{upload}` that is checked against the
 * declared `size` here, and against the real bytes when they arrive.
 *
 * Needs the `media` scope. A link fetch is costly for us and for the host, so
 * each key gets its own limit (20 fetches that store nothing per 10 minutes,
 * `url_ingest_rate_limited`) on top of the API's. Honours `Idempotency-Key`: a retry stores nothing twice.
 */
async function handlePost(request: NextRequest) {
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
    const hasUrl = body.url !== undefined;
    const hasUpload = body.upload !== undefined;
    if (hasUrl === hasUpload) {
      return apiError(
        400,
        'invalid_request_error',
        'invalid_body',
        'Send exactly one source: `url` (a public link the server fetches) or `upload` (a file you send yourself).',
        hasUrl ? 'upload' : 'url',
        headers,
      );
    }
    if (hasUrl && (typeof body.url !== 'string' || !body.url.trim())) {
      return apiError(400, 'invalid_request_error', 'invalid_body', '`url` must be the public link to the file.', 'url', headers);
    }
    const upload = hasUpload ? parseUpload(body.upload) : null;
    if (upload && !upload.ok) {
      return apiError(400, 'invalid_request_error', upload.code, upload.message, upload.param, headers);
    }
    const sourceUrl = typeof body.url === 'string' ? body.url.trim() : '';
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

    // `{upload}`: a one-time address on the agent's upload endpoint. Nothing is
    // stored until the file arrives there, so there is nothing to idempotency-key.
    if (upload) {
      const declared = (body.upload as { size: number }).size;
      const storage = await checkMediaStorage({ workspaceId, actorId: ownerId, incomingBytes: declared });
      if (!storage.ok) {
        return apiError(402, 'invalid_request_error', storage.refusal.code, storage.refusal.message, 'upload.size', headers);
      }
      const ticket = await mintUploadTicket({ userId: ownerId, workspaceId, postIds });
      return NextResponse.json(
        {
          object: 'media_upload',
          uploadUrl: ticket.uploadUrl,
          method: 'PUT',
          expiresAt: ticket.expiresAt.toISOString(),
          attachesTo: ticket.postIds,
          maxBytes: upload.cap,
        },
        { status: 201, headers },
      );
    }

    // Counted before the fetch, given back once it stored a file: only fetches
    // that store nothing count, as on MCP add_media(url) (a scan through us is
    // all failures, a migration all stored files).
    const limitKey = `api-v1-url-ingest:${auth.principal.keyId}`;
    const limited = rateLimit(limitKey, URL_INGEST_PER_WINDOW, URL_INGEST_WINDOW_MS);
    if (!limited.allowed) {
      return apiError(
        429,
        'rate_limit_error',
        'url_ingest_rate_limited',
        `Too many URL uploads with this key: at most ${URL_INGEST_PER_WINDOW} that could not be stored per 10 minutes (a link that stores a file does not count). Retry in ${limited.retryAfterSeconds}s.`,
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
      releaseRateLimit(limitKey);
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

export const GET = withApiRequestAnalytics('GET /v1/media', handleGet);
export const POST = withApiRequestAnalytics('POST /v1/media', handlePost);
