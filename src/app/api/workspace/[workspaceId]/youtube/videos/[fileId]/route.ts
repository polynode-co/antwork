import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { openYouTubeRoute, readJson, refusalResponse } from '@/lib/youtube-uploads/http';
import { markFile, type Mark } from '@/lib/youtube-uploads/mark';

const MARKS: unknown[] = ['not_for_youtube', 'already_on_youtube', null] satisfies (Mark | null)[];

/** PUT `{mark}`: take a video off the list, or null to bring it back. */
export async function PUT(request: NextRequest, props: { params: Promise<{ workspaceId: string; fileId: string }> }) {
  const { workspaceId, fileId } = await props.params;
  let userId: string | undefined;
  try {
    const opened = await openYouTubeRoute(request, workspaceId);
    if (opened instanceof NextResponse) return opened;
    userId = opened.person.uid;
    const { mark } = await readJson(request);
    if (!/^[0-9a-f]{40}$/.test(fileId) || !MARKS.includes(mark)) return NextResponse.json({ code: 'invalid_body' }, { status: 400 });
    const result = await markFile(opened.person.uid, opened.workspace, fileId, mark as Mark | null);
    return result.ok ? NextResponse.json({ mark }) : refusalResponse(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.youtube.mark', { distinctId: userId, workspaceId, body: { error: 'Failed to save your answer.' } });
  }
}
