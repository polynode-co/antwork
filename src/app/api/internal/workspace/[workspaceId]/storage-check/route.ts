import { NextRequest, NextResponse } from 'next/server';
import { withWorkspaceOffer } from '@/lib/billing/refusal-offer';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { checkMediaStorage, storageRefusalForAgent } from '@/lib/media/storage-limit';

/**
 * POST /api/internal/workspace/[workspaceId]/storage-check
 *
 * Called by the agent service (OIDC auth) before it stores a file it moves
 * itself: MCP `add_media(file=…)` once the ChatGPT attachment is downloaded,
 * and `PUT /uploads/{ticket}` before it opens (declared length) and before it
 * finalizes (the bytes it received). `checkMediaStorage`
 * (`src/lib/media/storage-limit.ts`), the check every other door runs.
 *
 * Body: { actorId, size }
 * 200:  { ok: true }
 * 402:  { error: 'storage_limit_reached', userMessage, upgradeUrl, usedBytes, limitBytes }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const { actorId, size } = body;
    if (typeof actorId !== 'string' || !actorId || (size !== undefined && size !== null && typeof size !== 'number')) {
      // error-reporting: log-only — a check without an actor or with a non-numeric size: the agent's bug, refused with a code.
      return NextResponse.json(
        { error: 'invalid_arguments', message: 'actorId is required; size, when given, a number of bytes.' },
        { status: 400 }
      );
    }
    if (!(await isWorkspaceMember(actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    const storage = await checkMediaStorage({
      workspaceId,
      actorId,
      incomingBytes: typeof size === 'number' ? size : 0,
    });
    if (!storage.ok) {
      return NextResponse.json(await withWorkspaceOffer(storageRefusalForAgent(storage.refusal), workspaceId, storage.refusal.nextPlan), { status: 402 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.storage_check', {
      body: { error: 'Failed to check media storage.' },
      workspaceId,
    });
  }
}
