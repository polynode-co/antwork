import { NextRequest, NextResponse } from 'next/server';
import { initializeAdmin, admin, canSignUrls } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

/**
 * Proxy endpoint for Firebase Storage media (images and videos)
 * Generates signed URLs or proxies content for Firebase Storage media to avoid authentication issues
 * Usage: /api/image/proxy?url=https://firebasestorage.googleapis.com/...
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

    // Handle old proxy URLs that contain nested Firebase Storage URLs
    // Example: https://ngrok.../api/image/proxy?url=https://firebasestorage.googleapis.com/...
    if (imageUrl.includes('/api/image/proxy')) {
      try {
        const nestedUrl = new URL(imageUrl);
        const nestedUrlParam = nestedUrl.searchParams.get('url');
        if (nestedUrlParam) {
          imageUrl = nestedUrlParam;
        }
      } catch {
        // If URL parsing fails, try to extract Firebase Storage URL from the string
        const firebaseUrlMatch = imageUrl.match(/https:\/\/firebasestorage\.googleapis\.com\/[^\s&]+/);
        if (firebaseUrlMatch) {
          imageUrl = firebaseUrlMatch[0];
        }
      }
    }

    // Extract the path from Firebase Storage URL
    // Format: https://firebasestorage.googleapis.com/v0/b/bucket-name/o/path%2Fto%2Ffile.webp?alt=media&token=...
    const pathMatch = imageUrl.match(/\/o\/(.+?)(\?|$)/);
    if (!pathMatch || !pathMatch[1]) {
      return NextResponse.json(
        { error: 'Invalid Firebase Storage URL format' },
        { status: 400 }
      );
    }

    const path = decodeURIComponent(pathMatch[1]);
    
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

    // Check if we can sign URLs (requires service account credentials)
    // In local dev without credentials, skip signing and use original URL
    if (canSignUrls()) {
      try {
        const [signedUrl] = await file.getSignedUrl({
          action: 'read',
          expires: Date.now() + 3600000, // 1 hour
          version: 'v4',
        });

        // Redirect to the signed URL instead of proxying the file
        // This avoids authentication issues and reduces server load
        return NextResponse.redirect(signedUrl, {
          status: 302,
          headers: {
            'Cache-Control': 'public, max-age=3600, s-maxage=3600', // Cache for 1 hour
          },
        });
      } catch (signedUrlError: unknown) {
        // If signed URL generation fails unexpectedly, log and fall back
        const error = signedUrlError as Error;
        if (!error?.message?.includes('client_email') && 
            !error?.message?.includes('Cannot sign data')) {
          console.error('Unexpected error generating signed URL:', signedUrlError);
        }
        // Fall through to use original URL
      }
    }
    
    // Fallback: proxy the image content directly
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

