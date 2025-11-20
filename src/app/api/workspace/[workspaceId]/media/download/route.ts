import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import admin from 'firebase-admin';

export async function GET(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { searchParams } = new URL(request.url);
    const mediaId = searchParams.get('mediaId');
    const workspaceId = params.workspaceId;

    if (!mediaId) {
      return NextResponse.json(
        { error: 'Media ID is required' },
        { status: 400 }
      );
    }

    // Check if mediaId is a URL (for post media) or a document ID (for uploaded media)
    const isUrl = mediaId.startsWith('http://') || mediaId.startsWith('https://');
    
    let url: string;
    let fileName: string | undefined;
    
    if (isUrl) {
      // mediaId is a URL - extract path directly (for post media)
      url = mediaId;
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
    console.error('Error downloading media:', error);
    return NextResponse.json(
      { error: 'Failed to download media' },
      { status: 500 }
    );
  }
}

