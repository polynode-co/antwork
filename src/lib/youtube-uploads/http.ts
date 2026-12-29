import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isDocumentId } from '@/lib/firestore-ids';
import type { Approver, ApproveRefusal } from './approve';
import { reviewWorkspace, type ReviewWorkspace } from './approver';
import { youtubePageEnabled } from './switch';
import { uploadView } from './view';

/**
 * The door of every YouTube page route: the switch, a signed-in person (a
 * Firebase session, never an API key or an AI client's token) and their place
 * in the workspace.
 */
export async function openYouTubeRoute(
  request: NextRequest,
  workspaceId: string,
): Promise<NextResponse | { person: Approver; workspace: ReviewWorkspace }> {
  if (!youtubePageEnabled() || !isDocumentId(workspaceId)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const auth = await verifyAuthAndSubscription(request);
  if (auth instanceof NextResponse) return auth;
  const workspace = await reviewWorkspace(auth.userId, workspaceId);
  if (!workspace) return NextResponse.json({ error: 'You cannot send posts in this workspace.', code: 'forbidden' }, { status: 403 });
  const name = (auth.decodedToken as { name?: unknown }).name;
  return { person: { uid: auth.userId, name: typeof name === 'string' && name.trim() ? name.trim() : null }, workspace };
}

export async function readJson(request: NextRequest): Promise<Record<string, unknown>> {
  const body: unknown = await request
    .json()
    // error-reporting: log-only — an unreadable body is refused field by field by the caller.
    .catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

const STATUS: Record<ApproveRefusal['code'], number> = {
  not_allowed: 403,
  changed: 409,
  gone: 404,
  already_approved: 409,
  already_on_youtube: 409,
  channel_not_connected: 409,
  time_passed: 422,
  too_far: 422,
  bad_cover: 422,
  too_late: 409,
};

/** The page words each `code` itself. */
export function refusalResponse(refusal: ApproveRefusal): NextResponse {
  return NextResponse.json(
    {
      code: refusal.code,
      ...(refusal.code === 'changed' ? { video: refusal.source } : {}),
      ...(refusal.code === 'already_approved' ? { upload: uploadView(refusal.upload) } : {}),
    },
    { status: STATUS[refusal.code] },
  );
}
