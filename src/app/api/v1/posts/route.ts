import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { hasScope } from '@/lib/api-keys/types';
import {
  createPosts,
  isBeyondScheduleHorizon,
  resolveTargets,
  MAX_SCHEDULE_DAYS,
  type ResolvedTarget,
} from '@/lib/posts/create-posts';
import { mapPlatformOptions } from '@/lib/platforms/common/platform-options';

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

const MAX_TARGETS = 25;

type Body = Record<string, unknown>;

export async function POST(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;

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
    if (accounts.length > MAX_TARGETS) {
      return apiError(
        400,
        'invalid_request_error',
        'too_many_accounts',
        `A single request can target at most ${MAX_TARGETS} accounts.`,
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

    // Drafting and sending are separate permissions, as they are separate steps
    // everywhere else in this product. A `write` key can draft; sending needs
    // `publish`.
    if (!isDraft && !hasScope(auth.principal.scopes, 'publish')) {
      return apiError(
        403,
        'permission_error',
        'insufficient_scope',
        'Creating a post that will be published needs the `publish` scope. Use `draft: true` to only create a draft.',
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

    const result = await createPosts({
      ownerId,
      workspaceId: workspace.workspaceId,
      targets: accounts,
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
      // `queued` — accepted, and a Cloud Task exists (or it is a draft).
      // `rejected` — refused before anything was written.
      // `failed` — written, but could not be dispatched.
      status: p.status,
      reason: p.reason ?? null,
      message: p.error ?? null,
    }));

    const body202 = {
      object: 'post_batch' as const,
      campaignId: result.campaignId ?? null,
      posts,
    };

    // Nothing was accepted. The array still ships, because the reason is on
    // each target and a bare error would throw it away.
    if (result.queued.length === 0) {
      const first = result.posts.find(p => p.status !== 'queued');
      return NextResponse.json(
        {
          error: {
            type: 'invalid_request_error',
            code: first?.reason ?? 'no_targets_accepted',
            message: first?.error ?? 'No target account accepted this post.',
            param: 'accounts',
          },
          ...body202,
        },
        { status: 400 },
      );
    }

    return NextResponse.json(body202, { status: 202 });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.create', ownerId);
  }
}
