import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { initializeAdmin, canSignUrls, getAdminStorage } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import {
  isAllowedContentType,
  maxBytesFor,
  storageObjectPath,
  publicMediaUrl,
  type UploadKind,
} from '@/lib/media/upload-contract';
import { formatUploadCap } from '@/lib/media/upload-limits';
import { checkMediaStorage, storageRefusalForWeb } from '@/lib/media/storage-limit';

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

const SIGNED_URL_TTL_MS = 10 * 60 * 1000; // 10 minutes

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
      return NextResponse.json({ error: 'Invalid JSON body', code: 'invalid_body' }, { status: 400 });
    }

    const { workspaceId, fileName, contentType, size, kind, resumable } = body as {
      workspaceId?: string;
      fileName?: string;
      contentType?: string;
      size?: number;
      kind?: UploadKind;
      /** Ask for a resumable session rather than one signed PUT (#3498). */
      resumable?: boolean;
    };

    const uploadKind: UploadKind = kind === 'logo' ? 'logo' : 'media';

    if (!workspaceId || !fileName || !contentType) {
      return NextResponse.json(
        { error: 'workspaceId, fileName and contentType are required', code: 'invalid_body' },
        { status: 400 }
      );
    }

    if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
      // Says what arrived, never the value of anything but a number: the
      // client's failure event carries this message, and "0", "missing" and
      // "a string" are three different defects (#3061).
      const received = size === undefined || size === null ? 'none' : typeof size === 'number' ? String(size) : `a ${typeof size}`;
      return NextResponse.json(
        { error: `A positive size is required (received ${received})`, code: 'size_invalid' },
        { status: 400 }
      );
    }

    if (!isAllowedContentType(uploadKind, contentType)) {
      return NextResponse.json(
        // `contentType` too: a file the browser could not type (often HEIC)
        // arrives as application/octet-stream (`storage-service.ts`).
        { error: `Content type ${contentType} is not allowed for ${uploadKind}`, code: 'content_type_not_allowed', contentType },
        { status: 400 }
      );
    }

    const sizeLimit = maxBytesFor(uploadKind, contentType);
    if (size > sizeLimit) {
      return NextResponse.json(
        {
          error: `File exceeds the ${formatUploadCap(sizeLimit)} limit for ${contentType}`,
          limitBytes: sizeLimit,
          code: 'file_too_large',
        },
        { status: 413 }
      );
    }

    // The check Storage Rules could not reliably perform.
    if (!(await isWorkspaceMember(authResult.userId, workspaceId))) {
      return NextResponse.json(
        { error: 'Forbidden - not a member of this workspace', code: 'workspace_forbidden' },
        { status: 403 }
      );
    }

    // The plan's media storage (`storage-limit.ts`), checked here because
    // this is the last step before the browser writes the bytes. A logo is
    // not library media and is not counted.
    if (uploadKind === 'media') {
      const storage = await checkMediaStorage({ workspaceId, actorId: authResult.userId, incomingBytes: size });
      if (!storage.ok) {
        return NextResponse.json(storageRefusalForWeb(storage.refusal), { status: 402 });
      }
    }

    initializeAdmin();

    if (!(await canSignUrls())) {
      // A developer's `gcloud auth application-default login` credential is a
      // USER: it has no `client_email`, so no v4 signature can be produced and
      // no IAM grant changes that. Locally that is not a misconfiguration to
      // report, it is the ordinary setup — so send the client to the route that
      // takes the bytes itself.
      if (process.env.NODE_ENV !== 'production') {
        return NextResponse.json({ mode: 'proxy', uploadPath: '/api/media/upload' });
      }

      // Deployed, this IS a misconfiguration, and one worth failing loudly on.
      // Quietly proxying every upload through Cloud Run would hide it until
      // someone posted a video and hit the 32 MB request cap.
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

    const path = storageObjectPath(workspaceId, uploadKind, fileName);
    const bucket = getAdminStorage().bucket();
    const file = bucket.file(path);

    // A large media file goes into a resumable session instead, so a dropped
    // connection or a Retry carries on from the last byte the bucket holds
    // rather than from the first (#3498). The session URL is the credential
    // (valid a week) and is bound to this object, this content type and this
    // size: the bucket refuses an upload that ends at any other length.
    // `origin` lets the browser's chunk PUTs through the bucket's CORS.
    if (uploadKind === 'media' && resumable === true) {
      const origin = request.headers.get('origin') || process.env.APP_URL || request.nextUrl.origin;
      const [sessionUrl] = await file.createResumableUpload({
        origin,
        metadata: { contentType, contentLength: size },
      });
      return NextResponse.json({
        mode: 'resumable',
        sessionUrl,
        publicUrl: publicMediaUrl(bucket.name, path),
        path,
        contentType,
      });
    }

    // v4 signed PUT. `contentType` is bound into the signature, so the browser
    // must send exactly this header or GCS rejects the upload.
    const [uploadUrl] = await file.getSignedUrl({
      action: 'write',
      version: 'v4',
      expires: Date.now() + SIGNED_URL_TTL_MS,
      contentType,
    });

    return NextResponse.json({
      mode: 'signed',
      uploadUrl,
      publicUrl: publicMediaUrl(bucket.name, path),
      path,
      contentType,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.media.upload_url', {
      body: { error: 'Failed to create upload URL' },
    });
  }
}
