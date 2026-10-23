import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { postContext } from '@/lib/posts/post-context';

// error-reporting: log-only — a malformed request from the agent, refused with
// a code; nothing was read.
const invalid = (message: string) => NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

/**
 * POST /api/internal/workspace/[workspaceId]/post-context
 *
 * Called by the agent service (OIDC auth) for MCP `get_post_context` once
 * `CONTEXT_VIA_NEXT` is on: `postContext` in `src/lib/posts/post-context.ts`,
 * every read of the drafting bundle in one call.
 *
 * Body: { actorId, platform?, accountId?, accountIds? }
 * 200:  { result } — the bundle, or the error the tool returns as it is
 *       (`account_ambiguous`, no active account, …). The agent adds
 *       `mediaFirst`, its stamps and the first-draft hint to a bundle.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body.actorId !== 'string' || !body.actorId) return invalid('actorId is required.');
    for (const field of ['platform', 'accountId'] as const) {
      if (body[field] != null && typeof body[field] !== 'string') return invalid(`${field} must be a string.`);
    }
    if (body.accountIds != null && !Array.isArray(body.accountIds)) return invalid('accountIds must be a list.');
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    const result = await postContext({
      workspaceId,
      actorId: body.actorId,
      platform: (body.platform as string | null | undefined) ?? null,
      accountId: (body.accountId as string | null | undefined) ?? null,
      accountIds: (body.accountIds as unknown[] | null | undefined) ?? null,
    });
    return NextResponse.json({ result });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.post_context', {
      body: { error: 'Failed to build the drafting context.' },
      workspaceId,
    });
  }
}
