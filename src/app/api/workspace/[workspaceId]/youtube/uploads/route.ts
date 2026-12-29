import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { parseAnswers } from '@/lib/youtube-uploads/answers';
import { approveVideo } from '@/lib/youtube-uploads/approve';
import { openYouTubeRoute, readJson, refusalResponse, withName } from '@/lib/youtube-uploads/http';
import { uploadView } from '@/lib/youtube-uploads/view';

/** POST: the signed-in person approves one video. `{fileId, version, ...answers}` (`UploadAnswers`). */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  let userId: string | undefined;
  try {
    const opened = await openYouTubeRoute(request, workspaceId);
    if (opened instanceof NextResponse) return opened;
    userId = opened.person.uid;
    const body = await readJson(request);
    const { fileId, version } = body;
    if (typeof fileId !== 'string' || !/^[0-9a-f]{40}$/.test(fileId) || typeof version !== 'string') {
      return NextResponse.json({ code: 'invalid_body' }, { status: 400 });
    }
    const parsed = parseAnswers(body);
    if (!parsed.ok) return NextResponse.json({ code: 'invalid_answer', field: parsed.field }, { status: 422 });
    const result = await approveVideo({ workspace: opened.workspace, person: await withName(opened.person), fileId, version, answers: parsed.answers });
    return result.ok ? NextResponse.json({ upload: uploadView(result.upload) }) : refusalResponse(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.youtube.approve', { distinctId: userId, workspaceId, body: { error: 'Failed to approve the video.' } });
  }
}
