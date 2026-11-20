import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { discoverPlatformPosts } from '@/lib/platforms/discovery';

/**
 * POST /api/internal/workspace/[workspaceId]/platform-discovery
 *
 * Called by the agent service (OIDC auth) for MCP `fetch_platform_posts` with
 * `source` "search" or "account": `discoverPlatformPosts`
 * (`src/lib/platforms/discovery/index.ts`), the engine
 * `POST /api/v1/accounts/{id}/platform-posts:fetch` uses with `source`.
 * `source` "own" stays on the sibling `platform-posts` route.
 *
 * Body: { actorId, platform, source, query?, handle?, accountId?, sinceDays?, limit? }
 * 200:  `DiscoveryResult` (posts ranked by `outlierScore`; `unsupported: true` on a network with no read path)
 * 4xx:  { error: <code>, message, userMessage?, upgradeUrl?, resetsAt?, reauthUrl?, accountId?, preview? } — the tool returns it as it is.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const { actorId, platform, source, query, handle, accountId, sinceDays, limit } = body;
    const optionalString = (v: unknown) => v === undefined || v === null || typeof v === 'string';
    const optionalInt = (v: unknown) => v === undefined || v === null || (typeof v === 'number' && Number.isInteger(v));
    if (
      typeof actorId !== 'string' ||
      !actorId ||
      typeof platform !== 'string' ||
      !platform ||
      (source !== 'search' && source !== 'account') ||
      !optionalString(query) ||
      !optionalString(handle) ||
      !optionalString(accountId) ||
      !optionalInt(sinceDays) ||
      !optionalInt(limit)
    ) {
      // error-reporting: log-only — the agent sent discovery arguments of the wrong type; refused before any network read.
      return NextResponse.json(
        {
          error: 'invalid_arguments',
          message: 'actorId and platform are strings; source is "search" or "account"; query, handle and accountId strings; sinceDays and limit integers.',
        },
        { status: 400 }
      );
    }
    if (!(await isWorkspaceMember(actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }

    const outcome = await discoverPlatformPosts({
      workspaceId,
      platform,
      source,
      query: (query as string | null) ?? undefined,
      handle: (handle as string | null) ?? undefined,
      accountId: (accountId as string | null) || undefined,
      actorId,
      sinceDays: (sinceDays as number | null) ?? undefined,
      limit: (limit as number | null) ?? undefined,
    });
    if (!outcome.ok) {
      // error-reporting: log-only — a product refusal (plan, budget, the network's answer) the model relays.
      const { code, status, message, userMessage, upgradeUrl, resetsAt, reauthUrl, nextStep, accountId: readerId, preview } = outcome;
      return NextResponse.json({ error: code, message, userMessage, upgradeUrl, resetsAt, reauthUrl, nextStep, accountId: readerId, preview }, { status });
    }
    return NextResponse.json(outcome.result);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.platform_discovery', {
      body: { error: 'Failed to search platform posts.' },
      workspaceId,
    });
  }
}
