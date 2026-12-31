import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { isDocumentId } from '@/lib/firestore-ids';
import { parseAnswers } from '@/lib/youtube-uploads/answers';
import { approveAgain, cancelUpload, moveUpload } from '@/lib/youtube-uploads/approve';
import { previewLinks } from '@/lib/youtube-uploads/freeze';
import { openYouTubeRoute, readJson, refusalResponse, withName } from '@/lib/youtube-uploads/http';
import { getUpload } from '@/lib/youtube-uploads/store';
import { uploadView } from '@/lib/youtube-uploads/view';

type Props = { params: Promise<{ workspaceId: string; uploadId: string }> };

const notFound = () => NextResponse.json({ code: 'gone' }, { status: 404 });

/** GET: links to the private copy, so an edit shows the video that will go up even if the library file changed. */
export async function GET(request: NextRequest, props: Props) {
  const { workspaceId, uploadId } = await props.params;
  let userId: string | undefined;
  try {
    const opened = await openYouTubeRoute(request, workspaceId);
    if (opened instanceof NextResponse) return opened;
    userId = opened.person.uid;
    const upload = isDocumentId(uploadId) ? await getUpload(workspaceId, uploadId) : null;
    if (!upload) return notFound();
    return NextResponse.json({ upload: uploadView(upload), ...(await previewLinks(upload)) });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.youtube.preview', { distinctId: userId, workspaceId, body: { error: 'Failed to load the video.' } });
  }
}

/**
 * PATCH changes an approved video that has not gone up. `{at}` alone moves it
 * (null: now) and keeps the approval; a full set of answers is a new approval.
 */
export async function PATCH(request: NextRequest, props: Props) {
  const { workspaceId, uploadId } = await props.params;
  let userId: string | undefined;
  try {
    const opened = await openYouTubeRoute(request, workspaceId);
    if (opened instanceof NextResponse) return opened;
    userId = opened.person.uid;
    const upload = isDocumentId(uploadId) ? await getUpload(workspaceId, uploadId) : null;
    if (!upload) return notFound();
    const body = await readJson(request);

    if (Object.keys(body).length === 1 && 'at' in body) {
      const { at } = body;
      if (at !== null && (typeof at !== 'string' || Number.isNaN(Date.parse(at)))) {
        return NextResponse.json({ code: 'invalid_answer', field: 'at' }, { status: 422 });
      }
      const moved = await moveUpload({ ...opened, upload, at });
      return moved.ok ? NextResponse.json({ upload: uploadView(moved.upload) }) : refusalResponse(moved);
    }

    const parsed = parseAnswers(body);
    if (!parsed.ok) return NextResponse.json({ code: 'invalid_answer', field: parsed.field }, { status: 422 });
    const result = await approveAgain({ workspace: opened.workspace, person: await withName(opened.person), upload, answers: parsed.answers, keepCover: body.keepCover === true });
    return result.ok ? NextResponse.json({ upload: uploadView(result.upload) }) : refusalResponse(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.youtube.change', { distinctId: userId, workspaceId, body: { error: 'Failed to change the video.' } });
  }
}

/** DELETE takes the approval back; the video is ready to review again. */
export async function DELETE(request: NextRequest, props: Props) {
  const { workspaceId, uploadId } = await props.params;
  let userId: string | undefined;
  try {
    const opened = await openYouTubeRoute(request, workspaceId);
    if (opened instanceof NextResponse) return opened;
    userId = opened.person.uid;
    const upload = isDocumentId(uploadId) ? await getUpload(workspaceId, uploadId) : null;
    if (!upload) return notFound();
    const result = await cancelUpload(opened.person, opened.workspace, upload);
    return result.ok ? NextResponse.json({ canceled: true }) : refusalResponse(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.youtube.cancel', { distinctId: userId, workspaceId, body: { error: 'Failed to cancel the upload.' } });
  }
}
