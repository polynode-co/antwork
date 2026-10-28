import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { listWorkspaces } from '@/lib/api-v1/workspace';
import { serializeWorkspace } from '@/lib/api-v1/serialize';
import { withIdempotency } from '@/lib/api-v1/idempotency';
import { getAdminDb } from '@/lib/firebase-admin';
import { createWorkspaceForUser } from '@/lib/workspace-provisioning';
import { isSignupHeldError } from '@/lib/signup-gate';
import { validateIdentity } from '@/lib/workspaces/update-workspace';
import { isWorkspaceLimitError, upgradeUrl } from '@/lib/billing/team-limits';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `GET /api/v1/workspaces` — the workspaces this key's owner has.
 *
 * Until now a `workspaceId` was only visible on an account or a post, so a
 * caller with two workspaces had to create a post to learn the id that
 * creating a post needs. Same `usable()` rule as `resolveWorkspace`: a
 * soft-deleted workspace is not listed, because nothing can be posted to it.
 *
 * Not paged: an owner has a handful of workspaces, and `/accounts` set the
 * precedent of returning a small owner-scoped set whole.
 */
async function handleGet(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;

    const workspaces = (await listWorkspaces(ownerId)).map((row) => serializeWorkspace(row.id, row.data));
    return NextResponse.json({ object: 'list', workspaces }, { headers: rateLimitHeaders(auth.rateLimit) });
  } catch (error) {
    return apiServerError(error, 'api.v1.workspaces.list', ownerId);
  }
}

/**
 * `POST /api/v1/workspaces` — create a workspace: `{ name, website? }`.
 *
 * Through `createWorkspaceForUser`, the one implementation behind the web's
 * "Create workspace" and MCP `create_workspace`, so the document has the same
 * shape whichever surface made it. No plan caps how many workspaces an
 * account has (`PLAN_LIMITS`). Honours `Idempotency-Key`: a retried create
 * must not leave two workspaces with one name.
 *
 * The signup gate can hold an account under review; that is a 403
 * `account_under_review`, not an error on our side.
 */
async function handlePost(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const owner = ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is the caller's
      // mistake, answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object.', undefined, headers);
    }
    const unknown = Object.keys(body).find((k) => k !== 'name' && k !== 'website');
    if (unknown) {
      return apiError(400, 'invalid_request_error', 'invalid_body', `Unknown field \`${unknown}\`. A workspace takes \`name\` and \`website\`.`, unknown, headers);
    }
    if (body.name === undefined) {
      return apiError(400, 'invalid_request_error', 'invalid_name', '`name` is required.', 'name', headers);
    }
    const identity = validateIdentity({ name: body.name, website: body.website });
    if (!identity.ok) {
      return apiError(400, 'invalid_request_error', identity.code, identity.message, identity.param, headers);
    }

    return await withIdempotency(request, owner, body, headers, async () => {
      try {
        const created = await createWorkspaceForUser({
          userId: owner,
          name: identity.updates.name,
          website: identity.updates.website || null,
        });
        const snap = await getAdminDb().collection('workspaces').doc(created.workspaceId).get();
        return { status: 201, body: serializeWorkspace(created.workspaceId, (snap.data() ?? {}) as Record<string, unknown>) };
      } catch (error) {
        // error-reporting: log-only — the plan's workspace limit is an expected refusal
        if (isWorkspaceLimitError(error)) {
          return {
            status: 402,
            body: {
              error: {
                type: 'permission_error',
                code: 'workspace_limit',
                message: `Your plan includes ${error.limit} workspace${error.limit === 1 ? '' : 's'}. Upgrade to Pro or Business for unlimited workspaces: ${upgradeUrl()}`,
              },
            },
          };
        }
        // error-reporting: log-only — the signup gate holding an account is
        // an expected outcome, already recorded as `signup_held`.
        if (!isSignupHeldError(error)) throw error;
        return {
          status: 403,
          body: {
            error: {
              type: 'permission_error',
              code: 'account_under_review',
              message: 'This account is being reviewed and cannot create a workspace yet.',
            },
          },
        };
      }
    });
  } catch (error) {
    return apiServerError(error, 'api.v1.workspaces.create', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/workspaces', handleGet);
export const POST = withApiRequestAnalytics('POST /v1/workspaces', handlePost);
