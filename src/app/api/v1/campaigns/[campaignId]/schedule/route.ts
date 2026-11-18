import { NextRequest } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { withIdempotency } from '@/lib/api-v1/idempotency';
import { campaignTikTokSettings, loadCampaign, parseScheduledFor, readTikTokSettings, sendCampaign } from '@/lib/api-v1/send';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `POST /api/v1/campaigns/{id}/schedule` `{scheduledFor}` — schedule every
 * post of a campaign at one time.
 *
 * MCP `schedule_post(campaign_id=…)`: each post through `scheduleStoredPost`
 * on its own. At most 10 posts. The create's batch answer, 202 when any was
 * accepted; poll each post with `GET /api/v1/posts/{id}`.
 */
async function handlePost(
  request: NextRequest,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'publish' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is the caller's
      // mistake, answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object: `{"scheduledFor": "..."}`.', undefined, headers);
    }
    const when = await parseScheduledFor(body, ownerId);
    if (!when.ok) return apiError(400, 'invalid_request_error', when.code, when.message, 'scheduledFor', headers);
    const tiktok = readTikTokSettings(body);
    if (!tiktok.ok) return apiError(400, 'invalid_request_error', 'invalid_option', tiktok.message, 'tiktokSettings', headers);

    const { campaignId } = await params;
    const campaign = await loadCampaign(ownerId, campaignId);
    if (!campaign.ok) {
      return campaign.code === 'campaign_not_found'
        ? apiError(404, 'invalid_request_error', 'campaign_not_found', campaign.message, undefined, headers)
        : apiError(400, 'invalid_request_error', 'too_many_posts', campaign.message, 'campaignId', headers);
    }
    const perPost = campaignTikTokSettings(campaign.snaps, tiktok.settings);
    if (!perPost.ok) return apiError(400, 'invalid_request_error', 'invalid_option', perPost.message, 'tiktokSettings', headers);

    return await withIdempotency(request, ownerId, { campaignId, action: 'schedule', ...body }, headers, () =>
      sendCampaign(campaign.snaps, campaignId, { kind: 'schedule', at: when.at, tiktokSettings: perPost.settings, actorId: ownerId! }, ownerId!),
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.campaigns.schedule', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/campaigns/{campaignId}/schedule', handlePost);
