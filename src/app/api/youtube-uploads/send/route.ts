import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyCronSecretRequest } from '@/lib/cron-secret';
import { isDocumentId } from '@/lib/firestore-ids';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { sendUpload, type SendOutcome } from '@/lib/youtube-uploads/send';

/** Anything but 2xx makes Cloud Tasks deliver the task again. */
const STATUS: Partial<Record<SendOutcome, number>> = { busy: 409, again: 503 };

/** Cloud Tasks' delivery of one approved upload. */
export async function POST(request: NextRequest) {
  if (!(await verifyGoogleOidcRequest()) && !(await verifyCronSecretRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = (await request
    .json()
    // error-reporting: log-only — an unreadable task is refused as a bad request just below.
    .catch(() => null)) as { uploadId?: unknown; at?: unknown } | null;
  const { uploadId, at } = body ?? {};
  if (typeof uploadId !== 'string' || !isDocumentId(uploadId) || typeof at !== 'number') {
    return NextResponse.json({ error: 'uploadId and at are required.' }, { status: 400 });
  }
  try {
    const outcome = await sendUpload(uploadId, at);
    return NextResponse.json({ outcome }, { status: STATUS[outcome] ?? 200 });
  } catch (error) {
    return serverErrorResponse(error, 'api.youtube_uploads.send', { body: { error: 'Failed to send the upload.' } });
  }
}
