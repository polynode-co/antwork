import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { isDocumentId } from '@/lib/firestore-ids';
import { DiscoveryPlatformError } from '@/lib/platforms/discovery/types';
import { openYouTubeRoute } from '@/lib/youtube-uploads/http';
import { uploadCounts } from '@/lib/youtube-uploads/stats';
import { getUpload } from '@/lib/youtube-uploads/store';
import type { YouTubeUpload } from '@/lib/youtube-uploads/types';

/** GET `?uploads=a,b`: views, likes and comments of published uploads, straight from YouTube. */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  let userId: string | undefined;
  try {
    const opened = await openYouTubeRoute(request, workspaceId);
    if (opened instanceof NextResponse) return opened;
    userId = opened.person.uid;
    const ids = [...new Set((request.nextUrl.searchParams.get('uploads') ?? '').split(',').filter(isDocumentId))].slice(0, 100);
    const uploads = (await Promise.all(ids.map((id) => getUpload(workspaceId, id)))).filter((u): u is YouTubeUpload => u !== null);
    return NextResponse.json({ counts: await uploadCounts(workspaceId, uploads) });
  } catch (error) {
    // error-reporting: log-only — YouTube would not say; the page shows the videos without their counts.
    if (error instanceof DiscoveryPlatformError) return NextResponse.json({ counts: {} });
    return serverErrorResponse(error, 'api.workspace.youtube.stats', { distinctId: userId, workspaceId, body: { error: 'Failed to load the numbers.' } });
  }
}
