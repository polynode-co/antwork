import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { initializeAdmin, getAdminStorage } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';

/**
 * Delete a single storage object on behalf of the caller.
 *
 * Counterpart to /api/media/upload-url: with `storage.rules` denying client
 * writes to `workspaces/**`, deleteObject() from the browser no longer works,
 * so deletion is authorized here with the Admin SDK instead.
 */
export const dynamic = 'force-dynamic';

/** Mirrors canAccessStoragePath in /api/media/signed-url. */
async function canMutateStoragePath(path: string, userId: string): Promise<boolean> {
  const wsMatch = path.match(/^workspaces\/([^/]+)\//);
  if (wsMatch) return isWorkspaceMember(userId, wsMatch[1]);
  const postMatch = path.match(/^posts\/([^/]+)\//);
  if (postMatch) return postMatch[1] === userId;
  return false;
}

export async function DELETE(request: NextRequest) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { searchParams } = new URL(request.url);
    const mediaUrl = searchParams.get('url');
    if (!mediaUrl) {
      return NextResponse.json({ error: 'url is required' }, { status: 400 });
    }

    // Accepts both the tokenless `?alt=media` form and older tokened URLs.
    const pathMatch = mediaUrl.match(/\/o\/(.+?)(\?|$)/);
    if (!pathMatch || !pathMatch[1]) {
      return NextResponse.json(
        { error: 'Invalid Firebase Storage URL format' },
        { status: 400 }
      );
    }
    const path = decodeURIComponent(pathMatch[1]);

    if (!(await canMutateStoragePath(path, authResult.userId))) {
      return NextResponse.json(
        { error: 'Forbidden - media is not in your workspace' },
        { status: 403 }
      );
    }

    initializeAdmin();
    const file = getAdminStorage().bucket().file(path);

    // Deleting an object that is already gone is a no-op, not an error — the
    // media page calls this while also removing the Firestore record.
    const [exists] = await file.exists();
    if (exists) {
      await file.delete();
    }

    return NextResponse.json({ deleted: true, path });
  } catch (error) {
    return serverErrorResponse(error, 'api.media.delete_object', {
      body: { error: 'Failed to delete object' },
    });
  }
}
