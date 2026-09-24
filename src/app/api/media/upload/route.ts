import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { initializeAdmin, canSignUrls, getAdminStorage } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import {
  MAX_PROXY_UPLOAD_BYTES,
  isAllowedContentType,
  maxBytesFor,
  storageObjectPath,
  publicMediaUrl,
  type UploadKind,
} from '@/lib/media/upload-contract';

/**
 * Take the bytes and put them in the bucket ourselves.
 *
 * THE FALLBACK, not the happy path. `/api/media/upload-url` hands the browser a
 * v4 signed URL so large videos go straight to GCS and never touch Cloud Run,
 * which caps request bodies at 32 MB. Signing needs a service-account identity,
 * and a developer running `gcloud auth application-default login` does not have
 * one: the credential is a user, it carries no `client_email`, and no amount of
 * IAM makes a user credential signable. So every local media upload failed with
 * a 500 and a message about impersonation flags.
 *
 * Uploading through the server needs no signature at all — the Admin SDK writes
 * with whatever ADC it has, and a developer's own credential has permission on
 * the dev bucket. So when signing is unavailable AND we are not in production,
 * `upload-url` points the client here instead.
 *
 * DEVELOPMENT ONLY, deliberately. In a deployed environment an unsignable
 * credential is a real misconfiguration, and quietly routing every upload
 * through Cloud Run would hide it until someone posted a video and hit the
 * 32 MB wall. There, `upload-url` still refuses and says why.
 */
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    // The same gate `upload-url` applies before it routes anyone here. Checked
    // again rather than trusted: this route is reachable directly, and "the
    // caller was told to use it" is not authorization.
    if (process.env.NODE_ENV === 'production' || (await canSignUrls())) {
      return NextResponse.json(
        { error: 'Direct upload is not available on this server' },
        { status: 404 }
      );
    }

    const workspaceId = request.headers.get('x-workspace-id');
    const fileName = request.headers.get('x-file-name');
    const contentType = request.headers.get('content-type');
    const uploadKind: UploadKind = request.headers.get('x-upload-kind') === 'logo' ? 'logo' : 'media';

    if (!workspaceId || !fileName || !contentType) {
      return NextResponse.json(
        { error: 'x-workspace-id, x-file-name and Content-Type are required' },
        { status: 400 }
      );
    }

    if (!isAllowedContentType(uploadKind, contentType)) {
      return NextResponse.json(
        { error: `Content type ${contentType} is not allowed for ${uploadKind}` },
        { status: 400 }
      );
    }

    if (!(await isWorkspaceMember(authResult.userId, workspaceId))) {
      return NextResponse.json(
        { error: 'Forbidden - not a member of this workspace' },
        { status: 403 }
      );
    }

    const body = Buffer.from(await request.arrayBuffer());

    if (body.byteLength === 0) {
      return NextResponse.json({ error: 'Empty body' }, { status: 400 });
    }

    // Two ceilings apply, and the lower one wins. The kind's own limit is the
    // product rule; the proxy limit exists because these bytes are buffered in
    // the server's memory rather than streamed past it.
    const limit = Math.min(maxBytesFor(uploadKind, contentType), MAX_PROXY_UPLOAD_BYTES);
    if (body.byteLength > limit) {
      return NextResponse.json(
        {
          error: `File exceeds the ${limit} byte limit for a server-side upload`,
          detail:
            'This is the local fallback used when the server cannot sign upload ' +
            'URLs. For a file this size, configure signing: run ' +
            '`gcloud auth application-default login` with ' +
            '`--impersonate-service-account` set to the app service account.',
        },
        { status: 413 }
      );
    }

    initializeAdmin();

    const path = storageObjectPath(workspaceId, uploadKind, fileName);
    const bucket = getAdminStorage().bucket();

    // `resumable: false` because the payload is already fully in memory and
    // bounded above — a resumable session would add a round trip for nothing.
    await bucket.file(path).save(body, { contentType, resumable: false });

    return NextResponse.json({ publicUrl: publicMediaUrl(bucket.name, path), path, contentType });
  } catch (error) {
    return serverErrorResponse(error, 'api.media.upload', {
      body: { error: 'Failed to upload media' },
    });
  }
}
