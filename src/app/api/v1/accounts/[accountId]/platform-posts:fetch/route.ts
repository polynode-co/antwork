import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { PLATFORM_POSTS_DEFAULT, PLATFORM_POSTS_MAX, platformReadLimited } from '@/lib/api-v1/platform-read-limit';
import {
  decodePostsCursor,
  fetchPlatformPosts,
  fetchUnsupportedReason,
  INVALID_CURSOR_MESSAGE,
  publishedRowCount,
} from '@/lib/platforms/common/fetch-platform-posts';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { discoverPlatformPosts, type DiscoveryOutcome } from '@/lib/platforms/discovery';
import type { DiscoveryPreview } from '@/lib/platforms/discovery/preview';
import { isYouTubePlatform, youtubeOffApi } from '@/lib/api-v1/youtube-off-api';

/** Token states the publisher refuses; the platform would refuse the read too. */
const BROKEN_TOKEN = new Set(['expired', 'needs_reconnection']);

/**
 * `POST /api/v1/accounts/{id}/platform-posts:fetch` — the account's recent
 * posts read back from the platform itself, Antwork's or not, with metrics
 * and permalinks.
 *
 * MCP `fetch_platform_posts` for one account, through the same
 * `fetchPlatformPosts`. A POST, not a GET, because it is not a free read: it
 * spends the account's platform API quota (and X bills per post returned,
 * so X reads are kept a week and served from there). So it has its own
 * per-key limit, 10 per 10 minutes, beside the general ones.
 *
 * A LinkedIn personal profile cannot be read back (LinkedIn closed the API):
 * it answers 200 with `unsupported: true` and the reason, and spends nothing.
 *
 * `source: "search"` (with `query`) or `"account"` (with `handle`) reads other
 * people's public posts instead, on this account's token, ranked by
 * `outlierScore`: MCP `fetch_platform_posts` with the same `source`, through
 * the same `discoverPlatformPosts` (`src/lib/platforms/discovery/`). Paid
 * plans only; X searches have a weekly budget per workspace owner.
 *
 * Instagram and TikTok own-post reads answer `nextCursor` while the account
 * has older posts; `cursor` (that value) reads the next page, the same as
 * MCP's `cursor` (#3366). Other networks answer their newest posts only.
 */

const SOURCES = new Set(['own', 'search', 'account']);
const FIELDS = new Set(['maxPosts', 'source', 'query', 'handle', 'sinceDays', 'cursor']);

/** The Free preview (#2944) as a lead sentence: the `/api/v1` error envelope carries a message, not extra fields. */
function previewSentence(preview: DiscoveryPreview | undefined): string {
  if (!preview) return ''
  if (!preview.postCount) return 'The read found no posts for this. '
  const topics = preview.topTopics.map((t) => t.topic).join(', ')
  return `The read found ${preview.postCount} posts${topics ? `; top topics: ${topics}` : ''}. `
}

/** A discovery refusal in the `/api/v1` envelope, one literal code per branch. */
function discoveryRefusal(outcome: Extract<DiscoveryOutcome, { ok: false }>, headers: Record<string, string>) {
  switch (outcome.code) {
    case 'invalid_arguments':
      return apiError(400, 'invalid_request_error', 'invalid_body', outcome.message, undefined, headers);
    case 'discovery_requires_upgrade':
      return apiError(402, 'permission_error', 'discovery_requires_upgrade', `${previewSentence(outcome.preview)}Reading other people's posts is part of every paid plan, and this workspace's owner is on Free. Upgrade: ${outcome.upgradeUrl ?? ''}`.trim(), undefined, headers);
    case 'discovery_x_weekly_limit':
      return apiError(429, 'rate_limit_error', 'discovery_x_weekly_limit', outcome.message, undefined, { ...headers, ...(outcome.resetsAt ? { 'X-Discovery-Resets-At': outcome.resetsAt } : {}) });
    case 'creator_not_found':
      return apiError(404, 'invalid_request_error', 'creator_not_found', outcome.message, 'handle', headers);
    case 'instagram_reconnect_for_discovery':
      return apiError(409, 'invalid_request_error', 'instagram_reconnect_for_discovery', outcome.message, undefined, headers);
    case 'no_connected_account':
    case 'reconnect_required':
      return apiError(409, 'invalid_request_error', 'account_inactive', outcome.message, undefined, headers);
    default:
      return apiError(502, 'api_error', 'platform_error', outcome.message, undefined, headers);
  }
}
async function handlePost(
  request: NextRequest,
  { params }: { params: Promise<{ accountId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const { accountId } = await params;

    // error-reporting: log-only — an empty body is the defaults.
    const raw = await request.text().catch(() => '');
    let body: Record<string, unknown> = {};
    if (raw.trim()) {
      try {
        body = JSON.parse(raw);
      } catch {
        // error-reporting: log-only — a caller's malformed JSON, answered 400.
        body = null as unknown as Record<string, unknown>;
      }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'The body must be a JSON object.', undefined, headers);
    }
    const unknown = Object.keys(body).find((k) => !FIELDS.has(k));
    if (unknown) {
      return apiError(400, 'invalid_request_error', 'invalid_body', `Unknown field \`${unknown}\`.`, unknown, headers);
    }
    const maxPosts = body.maxPosts ?? PLATFORM_POSTS_DEFAULT;
    if (typeof maxPosts !== 'number' || !Number.isInteger(maxPosts) || maxPosts < 1 || maxPosts > PLATFORM_POSTS_MAX) {
      return apiError(400, 'invalid_request_error', 'invalid_limit', `\`maxPosts\` must be an integer between 1 and ${PLATFORM_POSTS_MAX}.`, 'maxPosts', headers);
    }
    const source = body.source ?? 'own';
    if (typeof source !== 'string' || !SOURCES.has(source)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', '`source` is "own", "search" or "account".', 'source', headers);
    }
    for (const field of ['query', 'handle', 'cursor'] as const) {
      if (body[field] !== undefined && typeof body[field] !== 'string') {
        return apiError(400, 'invalid_request_error', 'invalid_body', `\`${field}\` must be a string.`, field, headers);
      }
    }
    if (source === 'own' && (body.query !== undefined || body.handle !== undefined || body.sinceDays !== undefined)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', '`query`, `handle` and `sinceDays` go with `source` "search" or "account".', 'source', headers);
    }
    if (source !== 'own' && body.cursor !== undefined) {
      return apiError(400, 'invalid_request_error', 'invalid_body', '`cursor` goes with `source` "own".', 'cursor', headers);
    }
    const cursor = body.cursor as string | undefined;
    const sinceDays = body.sinceDays;
    if (sinceDays !== undefined && (typeof sinceDays !== 'number' || !Number.isInteger(sinceDays) || sinceDays < 1 || sinceDays > 30)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', '`sinceDays` must be an integer between 1 and 30.', 'sinceDays', headers);
    }

    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    const data = snap.exists ? (snap.data() as Record<string, unknown>) : undefined;
    if (!data || !(await isWorkspaceMember(ownerId, String(data.workspaceId ?? '')))) {
      return apiError(404, 'invalid_request_error', 'account_not_found', `No social account \`${accountId}\` on this account.`, undefined, headers);
    }
    if (isYouTubePlatform(data.platform)) return youtubeOffApi(headers);
    const platform = String(data.platform ?? '');
    const entry = {
      object: 'platform_posts' as const,
      accountId,
      workspaceId: String(data.workspaceId ?? ''),
      platform,
      accountName: String(data.accountName ?? ''),
      accountHandle: String(data.accountHandle ?? ''),
    };

    if (source === 'search' || source === 'account') {
      if (data.isActive === false || BROKEN_TOKEN.has(String(data.tokenHealthStatus ?? 'healthy'))) {
        return apiError(409, 'invalid_request_error', 'account_inactive', 'This account cannot make reads right now. Reconnect it in Antwork.', undefined, headers);
      }
      const limitedRead = platformReadLimited(auth.principal.keyId, headers);
      if (limitedRead) return limitedRead;
      const outcome = await discoverPlatformPosts({
        workspaceId: entry.workspaceId,
        platform,
        accountId,
        source,
        query: body.query as string | undefined,
        handle: body.handle as string | undefined,
        sinceDays: sinceDays as number | undefined,
        limit: maxPosts,
      });
      if (!outcome.ok) return discoveryRefusal(outcome, headers);
      return NextResponse.json({ ...entry, ...outcome.result, object: 'discovered_posts' as const }, { headers });
    }

    const unsupported = fetchUnsupportedReason(data);
    if (unsupported) {
      return NextResponse.json({ ...entry, unsupported: true, unsupportedReason: unsupported, posts: [], postCount: 0 }, { headers });
    }
    if (data.isActive === false) {
      return apiError(409, 'invalid_request_error', 'account_inactive', 'This account is disconnected. Reconnect it in Antwork to read its posts.', undefined, headers);
    }
    if (BROKEN_TOKEN.has(String(data.tokenHealthStatus ?? 'healthy'))) {
      return apiError(409, 'invalid_request_error', 'token_invalid', 'The platform no longer accepts this account’s token. Reconnect it in Antwork to read its posts.', undefined, headers);
    }

    const pageOf = cursor === undefined ? null : decodePostsCursor(cursor);
    if (cursor !== undefined && (pageOf?.accountId !== accountId || pageOf?.platform !== platform)) {
      // Refused before the read limit, which it does not spend.
      return apiError(400, 'invalid_request_error', 'invalid_cursor', INVALID_CURSOR_MESSAGE, 'cursor', headers);
    }

    const limited = platformReadLimited(auth.principal.keyId, headers);
    if (limited) return limited;

    const outcome = await fetchPlatformPosts({
      workspaceId: entry.workspaceId,
      accountId,
      platform,
      maxPosts,
      ...(cursor !== undefined ? { cursor } : {}),
    });
    if (!outcome.ok && outcome.reason === 'invalid_cursor') {
      // error-reporting: log-only — a cursor this account's read did not return, answered 400.
      return apiError(400, 'invalid_request_error', 'invalid_cursor', outcome.message, 'cursor', headers);
    }
    if (!outcome.ok && outcome.reason === 'platform_error') {
      // error-reporting: log-only — the platform refused the read; a 502 says
      // so, where an empty 200 would read as an account with no posts.
      return apiError(502, 'api_error', 'platform_error', outcome.message, undefined, headers);
    }
    if (!outcome.ok && outcome.reason === 'reconnect_required') {
      // error-reporting: log-only — the platform refused the account's sign-in
      // during the read (#3433); answered as the stored-token check above.
      return apiError(409, 'invalid_request_error', 'token_invalid', outcome.message, undefined, headers);
    }
    if (!outcome.ok) {
      // error-reporting: log-only — the account changed between the two reads
      // (disconnected, moved); answered like the checks above.
      return apiError(409, 'invalid_request_error', 'account_inactive', outcome.message, undefined, headers);
    }
    // Published posts only: a YouTube video scheduled in Studio is listed
    // (`scheduled: true`) and counted apart.
    const published = publishedRowCount(outcome.posts);
    return NextResponse.json(
      {
        ...entry,
        posts: outcome.posts,
        postCount: published,
        ...(outcome.posts.length > published ? { scheduledCount: outcome.posts.length - published } : {}),
        ...(outcome.fetchedAt ? { cachedAt: outcome.fetchedAt } : {}),
        ...(outcome.nextCursor ? { nextCursor: outcome.nextCursor } : {}),
      },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.accounts.platform_posts', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/accounts/{accountId}/platform-posts:fetch', handlePost);
