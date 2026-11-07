import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { createRoutine, listRoutines } from '@/lib/routines/routines';
import { routineAppRefusal } from '@/lib/routines/http';

export const dynamic = 'force-dynamic';

/**
 * GET / POST /api/workspace/[workspaceId]/routines: the Routines page's list
 * and create (`src/lib/routines/routines.ts`).
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await listRoutines(userId, workspaceId);
    if (!result.ok) return routineAppRefusal(result);
    return NextResponse.json({ routines: result.routines });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.routines.list', { body: { error: 'Failed to load routines.' }, distinctId: userId, workspaceId });
  }
}

export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const body = (await request
      .json()
      // error-reporting: log-only — a malformed body is answered with the 400 below.
      .catch(() => ({}))) as Record<string, unknown>;
    const result = await createRoutine(userId, workspaceId, body ?? {});
    if (!result.ok) return routineAppRefusal(result);
    return NextResponse.json({ routine: result.routine }, { status: 201 });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.routines.create', { body: { error: 'Failed to save the routine.' }, distinctId: userId, workspaceId });
  }
}
