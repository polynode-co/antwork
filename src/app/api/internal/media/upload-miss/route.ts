import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { checkUploadMiss, type UploadMissTask } from '@/lib/media/upload-miss';

/**
 * POST /api/internal/media/upload-miss — did the AI's upload arrive?
 *
 * Cloud Tasks (OIDC, the app SA) calls it once an MCP upload address has
 * expired (queued by the internal `upload-ticket` route), or after a ChatGPT
 * send was held for its image (`awaitingSend`, `awaiting-media.ts`). It reads the ticket
 * and its posts and may capture `media_upload_missed`; it never changes what a
 * post says or when it goes out. 200 ends the task; a 5xx is our own failure
 * and is retried.
 */
export async function POST(request: NextRequest) {
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let task: UploadMissTask;
  try {
    task = (await request.json()) as UploadMissTask;
  } catch {
    // error-reporting: log-only — a body we did not enqueue; 200 so it is not retried.
    return NextResponse.json({ ok: false, error: 'invalid_body' });
  }
  // A held send (`awaitingSend`, #3555) has no ticket; every other check names one.
  if (!(task?.ticketId || task?.awaitingSend === true) || !task.userId || !task.workspaceId || !Array.isArray(task.postIds)) {
    return NextResponse.json({ ok: false, error: 'invalid_body' });
  }

  try {
    const outcome = await checkUploadMiss(task);
    return NextResponse.json({ ok: true, outcome });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.media.upload_miss', { workspaceId: task.workspaceId });
  }
}
