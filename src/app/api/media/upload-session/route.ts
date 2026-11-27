import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminStorage } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { parseSessionUrl, readSessionStatus } from '@/lib/media/upload-session';

/**
 * Where a resumable compose upload stands: how many bytes the bucket holds,
 * or that the file is complete, or that the session is gone (#3498).
 *
 * The browser asks this before it resumes a session, and after a 308 that
 * carried no readable `Range`. It answers
 * `{ complete: true }`, `{ complete: false, offset }` or `{ gone: true }`.
 */
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    // error-reporting: log-only — a body that is not JSON is refused below
    const body = await request.json().catch(() => null);
    const { workspaceId, sessionUrl, size } = (body ?? {}) as {
      workspaceId?: unknown;
      sessionUrl?: unknown;
      size?: unknown;
    };
    if (typeof workspaceId !== 'string' || !workspaceId || typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0) {
      return NextResponse.json(
        { error: 'workspaceId, sessionUrl and a positive size are required', code: 'invalid_body' },
        { status: 400 }
      );
    }

    if (!(await isWorkspaceMember(authResult.userId, workspaceId))) {
      return NextResponse.json(
        { error: 'Forbidden - not a member of this workspace', code: 'workspace_forbidden' },
        { status: 403 }
      );
    }

    // Only a session on our bucket, for this workspace: the server sends a
    // request to this URL, so it is never one the client chose freely.
    const url = parseSessionUrl(sessionUrl, getAdminStorage().bucket().name, workspaceId);
    if (!url) {
      return NextResponse.json({ error: 'Not an upload session of this workspace', code: 'invalid_session' }, { status: 400 });
    }

    return NextResponse.json(await readSessionStatus(url, size));
  } catch (error) {
    return serverErrorResponse(error, 'api.media.upload_session', {
      body: { error: 'Failed to read the upload session' },
    });
  }
}
