import { NextRequest, NextResponse } from 'next/server';
import { initializeAdmin, admin, canSignUrls } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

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
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    // authenticatedUserId available for additional verification if needed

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

    // Check if we can sign URLs (requires service account credentials)
    // In local dev without credentials, skip signing and use original URL
    if (canSignUrls()) {
      try {
        const [signedUrl] = await file.getSignedUrl({
          action: 'read',
          expires: Date.now() + 3600000, // 1 hour
          version: 'v4',
        });

        return NextResponse.json({ 
          signedUrl,
          expiresIn: 3600 // seconds
        });
      } catch (signError: unknown) {
        // If signing fails unexpectedly (not credential-related), log it
        const errorMessage = signError instanceof Error ? signError.message : String(signError);
        if (!errorMessage.includes('client_email') && 
            !errorMessage.includes('Cannot sign data')) {
          console.error('Unexpected error generating signed URL:', signError);
          throw signError;
        }
        // Fall through to use fallback options
      }
    }
    
    // Fallback: try to make file public, or use original URL
    try {
      // Try to make file public as fallback
      await file.makePublic();
      const publicUrl = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(path)}`;
      
      return NextResponse.json({ 
        signedUrl: publicUrl,
        expiresIn: 3600,
        isPublicUrl: true // Indicate this is a public URL, not a signed URL
      });
    } catch (publicError: unknown) {
      // Check if it's a uniform bucket-level access error
      const errorMessage = publicError instanceof Error ? publicError.message : String(publicError);
      if (errorMessage.includes('uniform bucket-level access')) {
        console.warn('Cannot make file public (uniform bucket-level access enabled). Using original URL.');
      }
      // Last resort: return original URL (may work if file has public read access)
      return NextResponse.json({ 
        signedUrl: mediaUrl,
        expiresIn: 3600,
        isOriginalUrl: true // Indicate this is the original URL
      });
    }
  } catch (error) {
    console.error('Error generating signed URL:', error);
    
    // Final fallback: return original URL
    const { searchParams } = new URL(request.url);
    const mediaUrl = searchParams.get('url');
    
    if (mediaUrl) {
      return NextResponse.json({ 
        signedUrl: mediaUrl,
        expiresIn: 3600,
        isOriginalUrl: true,
        error: 'Using original URL as fallback'
      });
    }
    
    return NextResponse.json(
      { error: 'Failed to generate signed URL' },
      { status: 500 }
    );
  }
}

