import { NextRequest } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { withIdempotency } from '@/lib/api-v1/idempotency';
import { campaignTikTokSettings, loadCampaign, readTikTokSettings, sendCampaign } from '@/lib/api-v1/send';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `POST /api/v1/campaigns/{id}/publish` — send every post of a campaign now.
 *
 * MCP `publish_post(campaign_id=…)`: each post through `publishPostById` (a
 * failed one retried), on its own, so one refused post does not hold the rest
 * back. At most 10 posts, as on MCP. The answer is the create's batch: a
 * `post_result` per post, 202 when any was accepted, 400 with the first
 * reason when none was. No wait; poll each post with `GET /api/v1/posts/{id}`.
 * TikTok posts take their settings in `tiktokSettings`, keyed by post id or one
 * answer for one TikTok account's posts (`campaignTikTokSettings`).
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

    const body = await request
      .json()
      // error-reporting: log-only — no body is a publish with no TikTok settings.
      .catch(() => null);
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

    const key = { campaignId, action: 'publish', ...(tiktok.settings ? { tiktokSettings: tiktok.settings } : {}) };
    return await withIdempotency(request, ownerId, key, headers, () =>
      sendCampaign(campaign.snaps, campaignId, { kind: 'publish', tiktokSettings: perPost.settings, actorId: ownerId! }, ownerId!),
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.campaigns.publish', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/campaigns/{campaignId}/publish', handlePost);
