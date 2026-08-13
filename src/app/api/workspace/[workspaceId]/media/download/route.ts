import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { adminDb } from '@/lib/firebase-admin';
import admin from 'firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';

export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  // Hoisted above the try so the catch can attribute the failure to a
  // person. An `$exception` with no distinctId cannot be joined to the
  // user, their plan, or the session replay that produced it.
  let authenticatedUserId: string | undefined;
  const params = await props.params;
  try {
    // Verify authentication only — downloading your own media should not be
    // gated on subscription status (otherwise users with stale plan data are
    // locked out of files they own).
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    authenticatedUserId = authResult.userId;

    const { searchParams } = new URL(request.url);
    const mediaId = searchParams.get('mediaId');
    const workspaceId = params.workspaceId;

    if (!mediaId) {
      return NextResponse.json(
        { error: 'Media ID is required' },
        { status: 400 }
      );
    }

    // Verify user has access to this workspace
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) {
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 404 }
      );
    }
    const workspaceData = workspaceDoc.data();
    if (workspaceData?.isActive === false) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }
    const isOwner = workspaceData?.ownerId === authenticatedUserId;
    const isMember = workspaceData?.members?.includes(authenticatedUserId);
    if (!isOwner && !isMember) {
      return NextResponse.json(
        { error: 'Unauthorized - not a member of this workspace' },
        { status: 403 }
      );
    }

    // Check if mediaId is a URL (for post media) or a document ID (for uploaded media)
    const isUrl = mediaId.startsWith('http://') || mediaId.startsWith('https://');

    let url: string;
    let fileName: string | undefined;

    if (isUrl) {
      // mediaId is a URL - verify the URL belongs to this workspace's storage path
      url = mediaId;

      // Extract path and verify it belongs to this workspace
      const pathMatch = url.match(/\/o\/(.+?)(\?|$)/);
      if (pathMatch && pathMatch[1]) {
        const path = decodeURIComponent(pathMatch[1]);
        // Verify the path contains the workspace ID (workspace media is stored under workspaces/{workspaceId}/)
        if (!path.includes(`workspaces/${workspaceId}/`) && !path.includes(`workspaces%2F${workspaceId}%2F`)) {
          return NextResponse.json(
            { error: 'Unauthorized - media does not belong to this workspace' },
            { status: 403 }
          );
        }
      }
      // fileName will be extracted from path later
    } else {
      // mediaId is a document ID - fetch from Firestore (for uploaded media)
      const mediaDoc = await adminDb.collection('media').doc(mediaId).get();
      
      if (!mediaDoc.exists) {
        return NextResponse.json(
          { error: 'Media not found' },
          { status: 404 }
        );
      }

      const mediaData = mediaDoc.data();
      
      // Verify workspace access
      if (mediaData?.workspaceId !== workspaceId) {
        return NextResponse.json(
          { error: 'Unauthorized' },
          { status: 403 }
        );
      }

      url = mediaData?.url || '';
      fileName = mediaData?.name || 'download';
    }
    
    // Handle old proxy URLs that contain nested Firebase Storage URLs
    if (url?.includes('/api/image/proxy')) {
      try {
        const nestedUrl = new URL(url);
        const nestedUrlParam = nestedUrl.searchParams.get('url');
        if (nestedUrlParam) {
          url = nestedUrlParam;
        }
      } catch {
        // error-reporting: log-only — a URL that will not parse is handled by the
        // fallback below
        // If URL parsing fails, try to extract Firebase Storage URL from the string
        const firebaseUrlMatch = url.match(/https:\/\/firebasestorage\.googleapis\.com\/[^\s&]+/);
        if (firebaseUrlMatch) {
          url = firebaseUrlMatch[0];
        }
      }
    }
    
    const pathMatch = url?.match(/\/o\/(.+?)(\?|$)/);
    
    if (!pathMatch || !pathMatch[1]) {
      return NextResponse.json(
        { error: 'Invalid media URL' },
        { status: 400 }
      );
    }

    const path = decodeURIComponent(pathMatch[1]);
    
    // Extract filename from path if not already set (for post media)
    if (!fileName) {
      fileName = path.split('/').pop() || 'download';
    }
    // Strip any query params that might have leaked into the filename
    fileName = fileName.split('?')[0];
    
    // Download file from Firebase Storage
    const bucket = admin.storage().bucket();
    const file = bucket.file(path);
    
    // Check if file exists
    const [exists] = await file.exists();
    if (!exists) {
      return NextResponse.json(
        { error: 'File not found in storage' },
        { status: 404 }
      );
    }

    // Get file metadata
    const [metadata] = await file.getMetadata();
    const contentType = metadata.contentType || 'application/octet-stream';
    
    // Download file as buffer
    const [fileBuffer] = await file.download();

    // Convert Buffer to Uint8Array for NextResponse compatibility
    const uint8Array = new Uint8Array(fileBuffer);

    // Return file with proper headers to force download
    return new NextResponse(uint8Array, {
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Content-Length': uint8Array.length.toString(),
      },
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.media_download', {
      distinctId: authenticatedUserId,
      body: { error: 'Failed to download media' },
    });
  }
}

