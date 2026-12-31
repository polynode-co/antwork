import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { openYouTubeRoute } from '@/lib/youtube-uploads/http';
import { noteOwnerLooked } from '@/lib/youtube-uploads/notify';
import { PAGE_SIZE, reviewChannels, reviewList, uploadLists } from '@/lib/youtube-uploads/list';

const FILE_ID = /^[0-9a-f]{40}$/;
const MAX_LIMIT = 1000;

function limitOf(value: string | null): number {
  const limit = Number.parseInt(value ?? '', 10);
  return Number.isFinite(limit) && limit > 0 ? Math.min(limit, MAX_LIMIT) : PAGE_SIZE;
}

/**
 * GET: what the YouTube page shows. Notes that the owner looked, for the reminder.
 * - no `part`: the channels, the videos to review and the approved ones.
 * - `part=uploads`: the approved ones, asked again while one is going up.
 * - `part=videos`: the videos to review; `hidden=1` for "Not for YouTube".
 * - `part=count`: how many wait for a review, for the menu.
 *
 * `limit` grows as the list is scrolled; `video` is a file to include.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  let userId: string | undefined;
  try {
    const opened = await openYouTubeRoute(request, workspaceId);
    if (opened instanceof NextResponse) return opened;
    userId = opened.person.uid;
    const query = request.nextUrl.searchParams;
    const part = query.get('part');
    const include = query.get('video');
    const wantsVideos = part !== 'uploads';
    const wantsUploads = part === null || part === 'uploads';
    const list = wantsVideos
      ? reviewList(workspaceId, {
          limit: part === 'count' ? 0 : limitOf(query.get('limit')),
          include: include && FILE_ID.test(include) ? include : null,
          hidden: query.get('hidden') === '1',
        })
      : null;
    const looked = part === null ? noteOwnerLooked(opened.person.uid, opened.workspace) : null;
    const channels = wantsUploads ? await reviewChannels(opened.person.uid, opened.workspace) : null;
    const uploads = channels ? await uploadLists(workspaceId, channels, limitOf(query.get('published'))) : null;
    const reminders = await looked;
    return NextResponse.json({ ...(await list), ...(channels ? { channels } : {}), ...(uploads ?? {}), ...(reminders ? { reminders } : {}) });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.youtube.read', { distinctId: userId, workspaceId, body: { error: 'Failed to load the videos.' } });
  }
}
