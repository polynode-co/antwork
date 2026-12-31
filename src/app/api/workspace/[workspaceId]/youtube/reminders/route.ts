import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { openYouTubeRoute, readJson } from '@/lib/youtube-uploads/http';
import { setReminders } from '@/lib/youtube-uploads/notify';

/** PUT `{on}`: the owner's reminder and daily summary emails. */
export async function PUT(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  let userId: string | undefined;
  try {
    const opened = await openYouTubeRoute(request, workspaceId);
    if (opened instanceof NextResponse) return opened;
    userId = opened.person.uid;
    const { on } = await readJson(request);
    if (typeof on !== 'boolean') return NextResponse.json({ code: 'invalid_body' }, { status: 400 });
    if (!(await setReminders(opened.person.uid, opened.workspace, on))) return NextResponse.json({ code: 'not_allowed' }, { status: 403 });
    return NextResponse.json({ on });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.youtube.reminders', { distinctId: userId, workspaceId, body: { error: 'Failed to save your choice.' } });
  }
}
