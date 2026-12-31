import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminStorage } from '@/lib/firebase-admin';
import { verifyTikTokPhotoToken } from '@/lib/platforms/tiktok/photo-links';

/**
 * One image of a TikTok photo post, for TikTok to download while it publishes
 * the post. Public by design, as TikTok sends no credentials: the signed,
 * expiring token is the access (`photo-links.ts` says what it can name). Never
 * a redirect, which TikTok refuses.
 */
export const dynamic = 'force-dynamic';

const NOT_FOUND = { error: 'No such photo' };

export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const path = verifyTikTokPhotoToken(token);
    if (!path) return NextResponse.json(NOT_FOUND, { status: 404 });

    const file = getAdminStorage().bucket().file(path);
    const [exists] = await file.exists();
    if (!exists) return NextResponse.json(NOT_FOUND, { status: 404 });

    const [bytes] = await file.download();
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        'Content-Type': 'image/jpeg',
        'Content-Length': String(bytes.length),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex',
      },
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.media.tiktok_photo', { body: { error: 'Could not read the photo' } });
  }
}
