import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { deleteRoutine, updateRoutine } from '@/lib/routines/routines';
import { routineAppRefusal } from '@/lib/routines/http';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ workspaceId: string; routineId: string }> };

/** PATCH / DELETE /api/workspace/[workspaceId]/routines/[routineId]: edit, pause/resume, delete. */
export async function PATCH(request: NextRequest, props: Props) {
  let userId: string | undefined;
  const { workspaceId, routineId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const body = (await request
      .json()
      // error-reporting: log-only — a malformed body is answered with the 400 below.
      .catch(() => ({}))) as Record<string, unknown>;
    const result = await updateRoutine(userId, workspaceId, routineId, body ?? {});
    if (!result.ok) return routineAppRefusal(result);
    return NextResponse.json({ routine: result.routine });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.routines.update', { body: { error: 'Failed to update the routine.' }, distinctId: userId, workspaceId });
  }
}

export async function DELETE(request: NextRequest, props: Props) {
  let userId: string | undefined;
  const { workspaceId, routineId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await deleteRoutine(userId, workspaceId, routineId);
    if (!result.ok) return routineAppRefusal(result);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.routines.delete', { body: { error: 'Failed to delete the routine.' }, distinctId: userId, workspaceId });
  }
}
