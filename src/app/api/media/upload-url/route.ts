import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { initializeAdmin, admin, canSignUrls } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';

/**
 * Mint a short-lived signed URL for uploading a single object into a
 * workspace's storage prefix.
 *
 * Why this exists: Storage Security Rules used to authorize these writes by
 * reaching into Firestore with `firestore.get()` to check workspace
 * membership. That cross-service lookup fails closed — when it fails, every
 * client upload breaks with storage/unauthorized without a single server-side
 * error to show for it. Authorization now happens here,
 * against the Admin SDK, and `storage.rules` denies client writes to
 * `workspaces/**` outright. Storage rules no longer depend on Firestore.
 *
 * The browser PUTs the bytes straight to GCS, so large videos never pass
 * through Cloud Run (which caps request bodies at 32 MB).
 */
export const dynamic = 'force-dynamic';

// Keep in step with the limits storage.rules used to enforce client-side.
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_MEDIA_BYTES = 1024 * 1024 * 1024; // 1 GB
const SIGNED_URL_TTL_MS = 10 * 60 * 1000; // 10 minutes

type UploadKind = 'media' | 'logo';

function isAllowedContentType(kind: UploadKind, contentType: string): boolean {
  if (kind === 'logo') return contentType.startsWith('image/');
  return (
    contentType.startsWith('image/') ||
    contentType.startsWith('video/') ||
    contentType === 'application/pdf'
  );
}

function maxBytesFor(kind: UploadKind): number {
  return kind === 'logo' ? MAX_IMAGE_BYTES : MAX_MEDIA_BYTES;
}

/**
 * Strip anything that could let a caller escape its workspace prefix or smuggle
 * a path separator into the object name. Firebase renders these names in the
 * media library, so keep them recognizable rather than hashing them outright.
 */
function sanitizeFileName(name: string): string {
  const base = name.split('/').pop()?.split('\\').pop() ?? 'file';
  const cleaned = base.replace(/[^A-Za-z0-9._ -]/g, '_').replace(/^\.+/, '');
  return cleaned.slice(0, 120) || 'file';
}

export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    // error-reporting: log-only — the body of a non-OK response may not be JSON;
    // the empty object feeds the message fallback below
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const { workspaceId, fileName, contentType, size, kind } = body as {
      workspaceId?: string;
      fileName?: string;
      contentType?: string;
      size?: number;
      kind?: UploadKind;
    };

    const uploadKind: UploadKind = kind === 'logo' ? 'logo' : 'media';

    if (!workspaceId || !fileName || !contentType) {
      return NextResponse.json(
        { error: 'workspaceId, fileName and contentType are required' },
        { status: 400 }
      );
    }

    if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
      return NextResponse.json({ error: 'A positive size is required' }, { status: 400 });
    }

    if (!isAllowedContentType(uploadKind, contentType)) {
      return NextResponse.json(
        { error: `Content type ${contentType} is not allowed for ${uploadKind}` },
        { status: 400 }
      );
    }

    if (size > maxBytesFor(uploadKind)) {
      return NextResponse.json(
        { error: `File exceeds the ${maxBytesFor(uploadKind)} byte limit` },
        { status: 413 }
      );
    }

    // The check Storage Rules could not reliably perform.
    if (!(await isWorkspaceMember(authResult.userId, workspaceId))) {
      return NextResponse.json(
        { error: 'Forbidden - not a member of this workspace' },
        { status: 403 }
      );
    }

    initializeAdmin();

    // Unlike /api/media/signed-url, there is no unsigned fallback here: the
    // whole point of this route is a signed PUT, so say what is wrong and how
    // to fix it rather than failing opaquely further down inside GCS.
    if (!(await canSignUrls())) {
      return NextResponse.json(
        {
          error: 'Storage signing is not configured on this server',
          detail:
            'Application Default Credentials carry no service-account identity, ' +
            'so a v4 signature cannot be produced. Locally, re-run ' +
            '`gcloud auth application-default login` with ' +
            '`--impersonate-service-account` set to the app service account.',
        },
        { status: 500 }
      );
    }

    const path = `workspaces/${workspaceId}/${uploadKind}/${Date.now()}-${sanitizeFileName(fileName)}`;
    const bucket = admin.storage().bucket();
    const file = bucket.file(path);

    // v4 signed PUT. `contentType` is bound into the signature, so the browser
    // must send exactly this header or GCS rejects the upload.
    const [uploadUrl] = await file.getSignedUrl({
      action: 'write',
      version: 'v4',
      expires: Date.now() + SIGNED_URL_TTL_MS,
      contentType,
    });

    // Objects under workspaces/** are world-readable by storage.rules, so the
    // tokenless media URL resolves without a download token.
    const publicUrl =
      `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/` +
      `${encodeURIComponent(path)}?alt=media`;

    return NextResponse.json({ uploadUrl, publicUrl, path, contentType });
  } catch (error) {
    return serverErrorResponse(error, 'api.media.upload_url', {
      body: { error: 'Failed to create upload URL' },
    });
  }
}
