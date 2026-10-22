import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { serializeMedia } from '@/lib/api-v1/serialize';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@/lib/api-v1/constants';
import { MEDIA_TYPES, listMediaPage, normalizeMediaType } from '@/lib/media/library';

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
