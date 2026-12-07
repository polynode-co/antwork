import { NextRequest, NextResponse } from 'next/server';
import { initializeAdmin, canSignUrls, getAdminStorage } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { storageEmulatorOn } from '@/lib/media/storage-origin';

/**
 * Authorize a storage object path for the caller. Without this, any subscribed
 * user could mint a signed URL (or makePublic) for an arbitrary object path,
 * including another workspace's media.
 */
async function canAccessStoragePath(path: string, userId: string): Promise<boolean> {
  const wsMatch = path.match(/^workspaces\/([^/]+)\//);
  if (wsMatch) return isWorkspaceMember(userId, wsMatch[1]);
  const postMatch = path.match(/^posts\/([^/]+)\//);
  if (postMatch) return postMatch[1] === userId;
  // Public, already-public brand assets cached from each platform's CDN.
  if (path.startsWith('social-profiles/')) return true;
  return false;
}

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

    // Authorization: only sign paths the caller can access.
    if (!(await canAccessStoragePath(path, authResult.userId))) {
      return NextResponse.json(
        { error: 'Forbidden - media is not in your workspace' },
        { status: 403 }
      );
    }

    // Get file from Firebase Storage
    const bucket = getAdminStorage().bucket();
    const file = bucket.file(path);
    
    // Check if file exists
    const [exists] = await file.exists();
    if (!exists) {
      return NextResponse.json(
        { error: 'File not found in storage' },
        { status: 404 }
      );
    }

    // The Storage emulator (`dev:emu`) serves the URL as it is; making it
    // "public" below would hand back a storage.googleapis.com address.
    if (storageEmulatorOn()) {
      return NextResponse.json({ signedUrl: mediaUrl, expiresIn: 3600, isOriginalUrl: true });
    }

    // Check if we can sign URLs (requires a service-account identity).
    // Without one — a plain user credential locally — fall through to the
    // unsigned URL rather than failing the request.
    if (await canSignUrls()) {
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
        // error-reporting: log-only — on the branch that does NOT rethrow.
        // A missing service-account private key is the expected local and
        // workload-identity case, and it falls through to the public-URL and
        // original-URL fallbacks below. Anything else is rethrown and handled
        // by the route's outer catch.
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
      // error-reporting: log-only — one rung of the signed-URL / public-URL
      // fallback chain; the other rung still runs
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
    // error-reporting: log-only — a URL that will not parse is handled by the
    // fallback below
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

