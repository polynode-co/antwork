import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { DRIVE_FILE_ID, DRIVE_PICK_MAX_FILES, importDriveFiles } from '@/lib/media/drive-import';
import { storageRefusalForWeb } from '@/lib/media/storage-limit';
import { rateLimit } from '@/lib/rate-limit';

/** Picks per user per window: each pick is up to 20 downloads. */
const PICKS_PER_WINDOW = 10;
const PICK_WINDOW_MS = 10 * 60 * 1000;

/**
 * POST /api/workspace/[workspaceId]/media/drive
 *
 * Files the user picked in the Google Picker on the Media page
 * (`DriveImportButton`), downloaded server-side with the short-lived
 * `drive.file` token the browser got for that pick, into the library. The
 * token is used for these downloads only; it is never stored or logged.
 *
 * Body: { accessToken, fileIds: string[] } (1–20 Drive file ids)
 * 200:  { results: [{ fileId, ok, mediaId?, url?, type?, mimeType?, size?, reused?, code? }] }
 *       Each file fails alone. `code` is an `ingestUrl` failure code, or
 *       `drive_token_invalid` (sign in to Google again) or `drive_not_granted`
 *       (the token cannot read that file).
 * 400:  `invalid_arguments`.
 * 402:  `storage_limit_reached` when storage was full before any file stored
 *       (the web refusal shape, for the plan toast).
 * 429:  `drive_import_rate_limited`.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  let userId: string | undefined;
  try {
    const auth = await verifyAuthAndSubscription(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;

    // error-reporting: log-only — an unparseable body is answered as a 400 below
    const body = (await request.json().catch(() => null)) as { accessToken?: unknown; fileIds?: unknown } | null;
    const accessToken = typeof body?.accessToken === 'string' ? body.accessToken.trim() : '';
    const fileIds = Array.isArray(body?.fileIds) ? body.fileIds : [];
    const validIds =
      fileIds.length > 0 &&
      fileIds.length <= DRIVE_PICK_MAX_FILES &&
      fileIds.every((id): id is string => typeof id === 'string' && DRIVE_FILE_ID.test(id));
    if (!accessToken || accessToken.length > 4096 || !validIds) {
      return NextResponse.json(
        { error: `accessToken and 1–${DRIVE_PICK_MAX_FILES} Drive fileIds are required.`, code: 'invalid_arguments' },
        { status: 400 },
      );
    }

    const workspace = await getAdminDb().collection('workspaces').doc(workspaceId).get();
    if (!workspace.exists || workspace.data()?.isActive === false) {
      return NextResponse.json({ error: 'Workspace not found', code: 'workspace_not_found' }, { status: 404 });
    }
    if (!(await isWorkspaceMember(userId, workspaceId))) {
      return NextResponse.json({ error: 'Forbidden', code: 'forbidden' }, { status: 403 });
    }

    const limited = rateLimit(`web-drive-import:${userId}`, PICKS_PER_WINDOW, PICK_WINDOW_MS);
    if (!limited.allowed) {
      return NextResponse.json(
        { error: 'Too many Google Drive picks in a row. Try again in a few minutes.', code: 'drive_import_rate_limited' },
        { status: 429, headers: { 'Retry-After': String(limited.retryAfterSeconds) } },
      );
    }

    const results = await importDriveFiles({ workspaceId, userId, accessToken, fileIds: [...new Set(fileIds as string[])] });
    // Nothing stored because storage is full: the web refusal, as the other
    // upload doors answer it, so the page shows its plan toast.
    const full = results.find((r) => !r.ok && r.code === 'storage_limit_reached');
    const refusal = full && !full.ok ? full.failure?.refusal : undefined;
    if (refusal && !results.some((r) => r.ok)) {
      return NextResponse.json(storageRefusalForWeb(refusal), { status: 402 });
    }
    return NextResponse.json({
      results: results.map((r) =>
        r.ok ? { fileId: r.fileId, ok: true, reused: r.reused, ...r.media } : { fileId: r.fileId, ok: false, code: r.code },
      ),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.media.drive', {
      body: { error: 'Failed to add the files from Google Drive.' },
      distinctId: userId,
      workspaceId,
    });
  }
}
