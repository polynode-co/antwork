import { NextRequest, NextResponse } from 'next/server';
import { initializeAdmin, admin } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

/**
 * Proxy endpoint for Firebase Storage images
 * Generates signed URLs for Firebase Storage images to avoid authentication issues
 * Usage: /api/image/proxy?url=https://firebasestorage.googleapis.com/...
 */
export async function GET(request: NextRequest) {
  try {
    // Initialize Firebase Admin
    initializeAdmin();
    
    const { searchParams } = new URL(request.url);
    const imageUrl = searchParams.get('url');

    if (!imageUrl) {
      return NextResponse.json(
        { error: 'Image URL is required' },
        { status: 400 }
      );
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

    // Try to generate signed URL with CORS-friendly settings
    // Expires in 1 hour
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
    } catch (signedUrlError) {
      // If signed URL generation fails (e.g., auth issues), fall back to original URL
      console.warn('Failed to generate signed URL, using original URL:', signedUrlError);
      const { searchParams } = new URL(request.url);
      const originalUrl = searchParams.get('url');
      
      if (originalUrl) {
        // Return redirect to original URL as fallback
        // This allows images to load if they have public read access or valid tokens
        return NextResponse.redirect(originalUrl, {
          status: 302,
        });
      }
      
      throw signedUrlError; // Re-throw if we can't fall back
    }
  } catch (error) {
    console.error('Error proxying image:', error);
    
    // Final fallback: try to return the original URL
    const { searchParams } = new URL(request.url);
    const imageUrl = searchParams.get('url');
    
    if (imageUrl) {
      // Return redirect to original URL as final fallback
      return NextResponse.redirect(imageUrl, {
        status: 302,
      });
    }
    
    return NextResponse.json(
      { error: 'Failed to proxy image' },
      { status: 500 }
    );
  }
}

