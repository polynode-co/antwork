import { NextRequest, NextResponse } from 'next/server';
import { initializeAdmin, admin } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

/**
 * Proxy endpoint for Firebase Storage and Google Cloud Storage media (images and videos)
 * Generates signed URLs or proxies content for storage media to avoid authentication issues
 * Usage:
 *   /api/image/proxy?url=https://firebasestorage.googleapis.com/...
 *   /api/image/proxy?url=https://storage.googleapis.com/...
 */
export async function GET(request: NextRequest) {
  try {
    // Initialize Firebase Admin
    initializeAdmin();

    const { searchParams } = new URL(request.url);
    let imageUrl = searchParams.get('url');

    if (!imageUrl) {
      return NextResponse.json(
        { error: 'Image URL is required' },
        { status: 400 }
      );
    }

    // Handle old proxy URLs that contain nested Storage URLs
    // Example: https://ngrok.../api/image/proxy?url=https://firebasestorage.googleapis.com/...
    if (imageUrl.includes('/api/image/proxy')) {
      try {
        const nestedUrl = new URL(imageUrl);
        const nestedUrlParam = nestedUrl.searchParams.get('url');
        if (nestedUrlParam) {
          imageUrl = nestedUrlParam;
        }
      } catch {
        // If URL parsing fails, try to extract Storage URL from the string
        const storageUrlMatch = imageUrl.match(/https:\/\/(firebasestorage|storage)\.googleapis\.com\/[^\s&]+/);
        if (storageUrlMatch) {
          imageUrl = storageUrlMatch[0];
        }
      }
    }

    let path: string;

    // Check if it's a Firebase Storage URL
    // Format: https://firebasestorage.googleapis.com/v0/b/bucket-name/o/path%2Fto%2Ffile.webp?alt=media&token=...
    const firebasePathMatch = imageUrl.match(/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/(.+?)(\?|$)/);

    // Check if it's a Google Cloud Storage URL
    // Format: https://storage.googleapis.com/bucket-name/path/to/file.webp
    const gcsPathMatch = imageUrl.match(/storage\.googleapis\.com\/[^/]+\/(.+?)(\?|$)/);

    if (firebasePathMatch && firebasePathMatch[1]) {
      path = decodeURIComponent(firebasePathMatch[1]);
    } else if (gcsPathMatch && gcsPathMatch[1]) {
      path = decodeURIComponent(gcsPathMatch[1]);
    } else {
      return NextResponse.json(
        { error: 'Invalid Storage URL format. Expected Firebase Storage or Google Cloud Storage URL.' },
        { status: 400 }
      );
    }
    
    // Get file from Firebase Storage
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

    // Always proxy the image content directly instead of redirecting
    // This prevents Next.js Image optimization from trying to optimize Firebase Storage URLs
    // which would fail due to authentication requirements
    // This is the default behavior in local dev without service account credentials
    // We fetch the file content and serve it to avoid CORS issues
    try {
      const [fileBuffer] = await file.download();
      
      // Determine content type from metadata or file extension
      const [metadata] = await file.getMetadata();
      let contentType = metadata.contentType;
      
      // Fallback: detect content type from file extension if metadata doesn't have it
      if (!contentType) {
        const ext = path.split('.').pop()?.toLowerCase();
        const mimeTypes: Record<string, string> = {
          'jpg': 'image/jpeg',
          'jpeg': 'image/jpeg',
          'png': 'image/png',
          'gif': 'image/gif',
          'webp': 'image/webp',
          'svg': 'image/svg+xml',
          'mp4': 'video/mp4',
          'mov': 'video/quicktime',
          'avi': 'video/x-msvideo',
          'webm': 'video/webm',
          'mkv': 'video/x-matroska',
        };
        contentType = mimeTypes[ext || ''] || 'application/octet-stream';
      }
      
      return new NextResponse(Uint8Array.from(fileBuffer), {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=3600, s-maxage=3600', // Cache for 1 hour
          'Access-Control-Allow-Origin': '*', // Allow CORS
        },
      });
    } catch (downloadError) {
      console.error('Error downloading file:', downloadError);
      // Last resort: redirect to original URL
      if (imageUrl) {
        return NextResponse.redirect(imageUrl, {
          status: 302,
          headers: {
            'Cache-Control': 'public, max-age=3600, s-maxage=3600',
          },
        });
      }
      throw downloadError;
    }
  } catch (error) {
    console.error('Error proxying image:', error);
    
    // Final fallback: try to return the original URL
    const { searchParams: errorSearchParams } = new URL(request.url);
    const fallbackUrl = errorSearchParams.get('url');
    
    if (fallbackUrl) {
      // Return redirect to original URL as final fallback
      return NextResponse.redirect(fallbackUrl, {
        status: 302,
      });
    }
    
    return NextResponse.json(
      { error: 'Failed to proxy image' },
      { status: 500 }
    );
  }
}
