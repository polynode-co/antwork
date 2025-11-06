import { NextRequest, NextResponse } from 'next/server';
import { initializeAdmin, admin } from '@/lib/firebase-admin';

/**
 * Generate signed URLs for Firebase Storage videos
 * 
 * Note: This endpoint requires Firebase Admin credentials configured.
 * In local development without credentials, it will return 500 errors,
 * but videos will still work using the original Firebase Storage URLs.
 * 
 * In production with proper credentials, signed URLs provide better
 * CORS handling and improved video playback reliability.
 */
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    // Initialize Firebase Admin
    initializeAdmin();
    
    const { searchParams } = new URL(request.url);
    const mediaUrl = searchParams.get('url');

    if (!mediaUrl) {
      return NextResponse.json(
        { error: 'Media URL is required' },
        { status: 400 }
      );
    }

    // Extract the path from Firebase Storage URL
    // Format: https://firebasestorage.googleapis.com/v0/b/bucket-name/o/path%2Fto%2Ffile.mp4?alt=media&token=...
    const pathMatch = mediaUrl.match(/\/o\/(.+?)(\?|$)/);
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

    // Generate signed URL with CORS-friendly settings
    // Expires in 1 hour
    const [signedUrl] = await file.getSignedUrl({
      action: 'read',
      expires: Date.now() + 3600000, // 1 hour
      version: 'v4',
    });

    return NextResponse.json({ 
      signedUrl,
      expiresIn: 3600 // seconds
    });
  } catch (error) {
    console.error('Error generating signed URL:', error);
    return NextResponse.json(
      { error: 'Failed to generate signed URL' },
      { status: 500 }
    );
  }
}

