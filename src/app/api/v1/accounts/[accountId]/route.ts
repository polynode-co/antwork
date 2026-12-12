import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { platformReadLimited } from '@/lib/api-v1/platform-read-limit';
import { serializeAccount } from '@/lib/api-v1/serialize';
import { createDraftContext, fetchBoards, platformSettingFields } from '@/lib/posts/draft-input';
import { dailyCapPosition, postingCapacity } from '@/lib/posts/daily-cap';
import { voiceSamplesFor } from '@/lib/posts/voice-samples';
import { bestTimesFor } from '@/lib/best-times/server';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { parsePostingSettings, type PostingSettings } from '@/lib/posts/posting-settings';
import { updateAccountPosting } from '@/lib/posts/posting-settings-store';
import { slackChannelContext } from '@/lib/posts/slack-channel-input';
import type { SocialAccount } from '@/types/database';
import { isYouTubePlatform, youtubeOffApi } from '@/lib/api-v1/youtube-off-api';

/**
 * `dailyPostCap` with `nextFreeAt` beside `remaining`: the earliest time a new
 * post fits the cap and the minimum gaps, from `postingCapacity`, as MCP
 * `get_post_context` reports it. The same read-cost rule: no read with room
 * and no gap rule, the next few hours with a gap, the next two days with no
 * room. Absent when the count or the capacity could not be read.
 */
async function capWithCapacity(
  account: { id: string; platform: string; workspaceId: string },
  posting: PostingSettings | null,
  ownerId: string,
) {
  const cap = await dailyCapPosition({ ...account, posting }, ownerId);
  if (!cap || cap.remaining === undefined || !account.workspaceId) return cap;
  const capacity = await postingCapacity({
    accountId: account.id,
    workspaceId: account.workspaceId,
    platform: account.platform,
    tier: cap.tier,
    posting,
    remaining: cap.remaining,
  });
  return capacity ? { ...cap, nextFreeAt: capacity.nextFreeAt } : cap;
}

/** What `include` may ask for: the parts of MCP `get_post_context` that cost a read. */
const INCLUDES = ['recentPosts', 'bestTimes'] as const;

/**
 * `GET /api/v1/accounts/{id}` — one account, plus what a post to it can set
 * and how much room it has today.
 *
 * - `settings`: the platform's per-post fields (the composer's settings panel,
 *   from `postSettings` in `platform-rules.json`).
 * - `slackChannels` / `defaultSlackChannel` on Slack: the channels the
 *   connecting person is in, live, and where a post without one goes.
 * - `boards` on Pinterest: the live board list, through the same `fetchBoards`
 *   the MCP drafting path uses. A lookup Pinterest refuses does not fail the
 *   read; `boards` is null and `boardsError` says why, with `reconnect` when
 *   the token is the problem.
 * - `dailyPostCap`: the cap on the owner's plan and what is left in the
 *   rolling 24 hours, as MCP `get_post_context` reports it and `commitPost`
 *   enforces it, with `nextFreeAt` (`postingCapacity`).
 * - `include=recentPosts`: up to 15 of the account's posts, its voice, the
 *   same list as `get_post_context`'s `recentPosts`. It can read the platform,
 *   so it shares the per-key platform-read limit with `platform-posts:fetch`.
 * - `include=bestTimes`: the composer's suggested times (`bestTimesFor`).
 *
 * An account someone else owns answers 404, not 403.
 */
async function handleGet(
  request: NextRequest,
  { params }: { params: Promise<{ accountId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const rawInclude = new URL(request.url).searchParams.get('include');
    const include = new Set(rawInclude ? rawInclude.split(',').map((s) => s.trim()).filter(Boolean) : []);
    const unknown = [...include].find((i) => !(INCLUDES as readonly string[]).includes(i));
    if (unknown) {
      return apiError(
        400,
        'invalid_request_error',
        'invalid_filter',
        `Unknown \`include\` value \`${unknown}\`. It takes ${INCLUDES.join(', ')}.`,
        'include',
        headers,
      );
    }

    const { accountId } = await params;
    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    const data = snap.exists ? (snap.data() as Record<string, unknown>) : undefined;
    if (!data || !(await isWorkspaceMember(ownerId, String(data.workspaceId ?? '')))) {
      return apiError(
        404,
        'invalid_request_error',
        'account_not_found',
        `No social account \`${accountId}\` on this account.`,
        undefined,
        headers,
      );
    }
    if (isYouTubePlatform(data.platform)) return youtubeOffApi(headers);

    if (include.has('recentPosts')) {
      const limited = platformReadLimited(auth.principal.keyId, headers);
      if (limited) return limited;
    }

    const account = serializeAccount(accountId, data);
    const extra: Record<string, unknown> = { settings: platformSettingFields(account.platform) };
    if (account.platform === 'pinterest') {
      const info = await fetchBoards(createDraftContext(account.workspaceId), { ...data, id: accountId });
      extra.boards = info.boards;
      if (info.boardsError) {
        extra.boardsError = info.boardsError;
        extra.reconnect = Boolean(info.reconnect);
      }
    }
    if (account.platform === 'slack') {
      const context = await slackChannelContext({ ...data, id: accountId } as unknown as SocialAccount);
      extra.slackChannels = context.slackChannels;
      extra.defaultSlackChannel = context.defaultSlackChannel;
    }
    const posting = parsePostingSettings(data.posting);
    extra.dailyPostCap = await capWithCapacity(
      { id: accountId, platform: account.platform, workspaceId: account.workspaceId },
      posting,
      ownerId,
    );
    extra.posting = posting;
    if (include.has('recentPosts')) {
      extra.recentPosts = await voiceSamplesFor(account.workspaceId, { ...data, id: accountId });
    }
    if (include.has('bestTimes')) {
      extra.bestTimes = await bestTimesFor(account.workspaceId, { id: accountId, platform: account.platform });
    }

    return NextResponse.json({ ...account, ...extra }, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.accounts.get', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/accounts/{accountId}', handleGet);

/**
 * `PATCH /api/v1/accounts/{id}` — the account's own posting rules
 * (`posting`: maxPostsPerDay, minGapMinutes, slots, timezone), through
 * `updateAccountPosting`, the write the web and MCP `update_workspace` share.
 */
async function handlePatch(request: NextRequest, { params }: { params: Promise<{ accountId: string }> }) {
  let ownerId: string | undefined;
  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is the caller's mistake, answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body) || !('posting' in body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Send `{"posting": {...}}`.', 'posting', headers);
    }
    const extraKeys = Object.keys(body).filter((k) => k !== 'posting');
    if (extraKeys.length) {
      return apiError(400, 'invalid_request_error', 'invalid_body', `\`${extraKeys[0]}\` cannot be changed here. Fields: posting.`, extraKeys[0], headers);
    }
    const { accountId } = await params;
    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    const workspaceId = snap.exists ? String(snap.get('workspaceId') ?? '') : '';
    if (!workspaceId || !(await isWorkspaceMember(ownerId, workspaceId))) {
      return apiError(404, 'invalid_request_error', 'account_not_found', `No social account \`${accountId}\` on this account.`, undefined, headers);
    }
    if (isYouTubePlatform(snap.get('platform'))) return youtubeOffApi(headers);
    const outcome = await updateAccountPosting({ workspaceId, accountId, actorId: ownerId, posting: body.posting });
    if (!outcome.ok && outcome.code === 'invalid_posting_settings') {
      return apiError(400, 'invalid_request_error', 'invalid_posting_settings', outcome.message, 'posting', headers);
    }
    if (!outcome.ok) {
      // `account_not_found` or `role_forbidden`, as `updateAccountPosting` names them.
      return apiError(outcome.status, 'invalid_request_error', outcome.code, outcome.message, undefined, headers);
    }
    const account = serializeAccount(accountId, snap.data() ?? {});
    const dailyPostCap = await capWithCapacity({ id: accountId, platform: account.platform, workspaceId }, outcome.posting, ownerId);
    return NextResponse.json(
      { ...account, settings: platformSettingFields(account.platform), dailyPostCap, posting: outcome.posting },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.accounts.patch', ownerId);
  }
}

export const PATCH = withApiRequestAnalytics('PATCH /v1/accounts/{accountId}', handlePatch);
