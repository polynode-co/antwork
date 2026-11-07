import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { listRecurrences } from '@/lib/posts/recurrence/store';

/**
 * GET /api/workspace/[workspaceId]/recurrences: the workspace's repeating and
 * evergreen posts, for the "Recurring & evergreen" list on Posts.
 * → { recurrences: RecurrenceView[] }
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  let userId: string;
  try {
    ({ userId } = await verifyAuth(request));
  } catch {
    // error-reporting: log-only — an unverifiable token is answered with a 401, which is the check working
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    if (!(await isWorkspaceMember(userId, workspaceId))) {
      return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 });
    }
    return NextResponse.json({ recurrences: await listRecurrences(workspaceId) });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.recurrences.list', {
      body: { error: 'Failed to list recurring posts.' },
      workspaceId,
    });
  }
}
