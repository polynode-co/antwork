import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { isDocumentId } from '@/lib/firestore-ids';
import { openYouTubeRoute, readJson } from '@/lib/youtube-uploads/http';
import { prepareVideo } from '@/lib/youtube-uploads/prepare';

/** POST: the composer hands a video and its YouTube text to the YouTube page. Sends nothing. */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  let userId: string | undefined;
  try {
    const opened = await openYouTubeRoute(request, workspaceId);
    if (opened instanceof NextResponse) return opened;
    userId = opened.person.uid;
    const { accountId, url, text, config, at, replaces } = await readJson(request);
    if (
      typeof accountId !== 'string' ||
      !isDocumentId(accountId) ||
      typeof url !== 'string' ||
      typeof text !== 'string' ||
      (at !== null && (typeof at !== 'string' || Number.isNaN(Date.parse(at))))
    ) {
      return NextResponse.json({ code: 'invalid_body' }, { status: 400 });
    }
    const result = await prepareVideo(opened.workspace, {
      accountId,
      url,
      text,
      config: config && typeof config === 'object' && !Array.isArray(config) ? (config as Record<string, unknown>) : {},
      at: typeof at === 'string' ? new Date(at).toISOString() : null,
      replaces: Array.isArray(replaces) ? replaces.filter((id): id is string => typeof id === 'string') : [],
    });
    return result.ok ? NextResponse.json({ fileId: result.fileId }) : NextResponse.json({ code: result.code }, { status: 409 });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.youtube.prepare', { distinctId: userId, workspaceId, body: { error: 'Failed to prepare the video.' } });
  }
}
