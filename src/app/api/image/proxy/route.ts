import { NextRequest, NextResponse } from 'next/server';
import { initializeAdmin } from '@/lib/firebase-admin';
import admin from 'firebase-admin';

export const dynamic = 'force-dynamic';

/**
 * Proxy endpoint for Firebase Storage images
 * This allows Next.js Image component to fetch authenticated Firebase Storage images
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

    // Get file metadata
    const [metadata] = await file.getMetadata();
    const contentType = metadata.contentType || 'image/jpeg';
    
    // Download file as buffer
    const [fileBuffer] = await file.download();

    // Return image with proper headers
    // Convert Buffer to Uint8Array for NextResponse compatibility
    return new NextResponse(new Uint8Array(fileBuffer), {
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=3600, s-maxage=3600', // Cache for 1 hour
      },
    });
  } catch (error) {
    console.error('Error proxying image:', error);
    return NextResponse.json(
      { error: 'Failed to proxy image' },
      { status: 500 }
    );
  }
}

