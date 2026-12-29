import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { ingestUrl } from '@/lib/media/ingest-url';
import { ingestFailureAnswer } from '@/lib/api-v1/ingest-errors';
import { storageRefusalForWeb } from '@/lib/media/storage-limit';
import { rateLimit, releaseRateLimit } from '@/lib/rate-limit';
import { URL_INGEST_PER_WINDOW, URL_INGEST_WINDOW_MS } from '@/lib/api-v1/constants';

/**
 * POST /api/workspace/[workspaceId]/media/ingest
 *
 * The browser's add-from-link, for an image pasted or dropped as html (Safari's
 * "Copy Image", a picture dragged off a website: the clipboard holds an
 * `<img src>`, not the bytes). The server fetches it, as MCP `add_media(url)`
 * and `POST /api/v1/media` `{url}` do, through the same `ingestUrl`: SSRF-safe,
 * the bytes decide the type, the owner's storage checked before anything is
 * stored. The browser never fetches the link itself (CORS would refuse most
 * hosts anyway).
 *
 * Only stores into the library: the caller attaches the answered `url` the way
 * it attaches any library file, so the composer's draft save stays the one
 * writer of the post's media list.
 *
 * Body: { url }
 * 201:  { mediaId, url, type, mimeType, size, durationSeconds, reused }
 * 400:  `invalid_arguments`, or the link's own failure code (`remote_http_error`,
 *       `unsupported_type`, …, as the API answers them), with `provider`,
 *       `reason`, `hostStatus` and `maxSize` when the failure has them.
 * 402:  `storage_limit_reached` (the web refusal shape, for the plan toast).
 * 429:  `url_ingest_rate_limited`: 20 links that stored nothing per 10 minutes.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  let userId: string | undefined;
  try {
    const auth = await verifyAuthAndSubscription(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;

    // error-reporting: log-only — an unparseable body is answered as a 400 below
    const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
    const url = typeof body?.url === 'string' ? body.url.trim() : '';
    if (!url) {
      return NextResponse.json({ error: 'url is required.', code: 'invalid_arguments' }, { status: 400 });
    }

    const workspace = await getAdminDb().collection('workspaces').doc(workspaceId).get();
    if (!workspace.exists || workspace.data()?.isActive === false) {
      return NextResponse.json({ error: 'Workspace not found', code: 'workspace_not_found' }, { status: 404 });
    }
    if (!(await isWorkspaceMember(userId, workspaceId))) {
      return NextResponse.json({ error: 'Forbidden', code: 'forbidden' }, { status: 403 });
    }

    // Counted before the fetch and given back once a file is stored, as the
    // API's key limit is: only links that store nothing count.
    const limitKey = `web-url-ingest:${userId}`;
    const limited = rateLimit(limitKey, URL_INGEST_PER_WINDOW, URL_INGEST_WINDOW_MS);
    if (!limited.allowed) {
      return NextResponse.json(
        { error: 'Too many image links in a row. Try again in a few minutes.', code: 'url_ingest_rate_limited' },
        { status: 429, headers: { 'Retry-After': String(limited.retryAfterSeconds) } },
      );
    }

    const outcome = await ingestUrl({ workspaceId, userId, sourceUrl: url, savedVia: 'web' });
    if (!outcome.ok) {
      if (outcome.failure.code === 'storage_limit_reached' && outcome.failure.refusal) {
        return NextResponse.json(storageRefusalForWeb(outcome.failure.refusal), { status: 402 });
      }
      // error-reporting: log-only — the link's own failure (the store failure
      // was reported inside `ingestUrl`).
      const { status, code, message } = ingestFailureAnswer(outcome.failure);
      // The page writes its own translated text per code (`link-failure.ts`);
      // these say which drive, why it withheld the file, and which limit.
      const { provider, reason, status: hostStatus, maxSize } = outcome.failure;
      return NextResponse.json(
        {
          error: message,
          code,
          ...(provider ? { provider } : {}),
          ...(reason ? { reason } : {}),
          ...(hostStatus ? { hostStatus } : {}),
          ...(maxSize ? { maxSize } : {}),
        },
        { status },
      );
    }
    releaseRateLimit(limitKey);
    return NextResponse.json({ ...outcome.media, reused: outcome.reused }, { status: 201 });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.media.ingest', {
      body: { error: 'Failed to add the image.' },
      distinctId: userId,
      workspaceId,
    });
  }
}
