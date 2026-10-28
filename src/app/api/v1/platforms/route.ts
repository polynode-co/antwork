import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiServerError } from '@/lib/api-v1/errors';
import { publicPlatforms } from '@/lib/api-v1/platforms';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `GET /api/v1/platforms` — character limits, media rules, daily caps and the
 * per-post settings of every platform, from `platform-rules.json`.
 *
 * The static half of MCP's `get_post_context`: what a model reads before it
 * writes, for code that writes the post itself. Any valid key may read it; it
 * holds nothing about the caller.
 */
async function handleGet(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request);
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;

    return NextResponse.json(
      { object: 'list', platforms: publicPlatforms() },
      { headers: rateLimitHeaders(auth.rateLimit) },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.platforms.list', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/platforms', handleGet);
