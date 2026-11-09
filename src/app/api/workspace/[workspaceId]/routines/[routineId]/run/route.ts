import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { runRoutineNow } from '@/lib/routines/routines';
import { routineAppRefusal } from '@/lib/routines/http';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ workspaceId: string; routineId: string }> };

/**
 * POST /api/workspace/[workspaceId]/routines/[routineId]/run: "Run it now" on
 * the Routines page, for a routine Antwork starts. One start per minute: the
 * same claim as a due time, so a double click starts it once.
 */
export async function POST(request: NextRequest, props: Props) {
  let userId: string | undefined;
  const { workspaceId, routineId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await runRoutineNow(userId, workspaceId, routineId);
    if (!result.ok) return routineAppRefusal(result);
    return NextResponse.json({ outcome: result.outcome, reason: result.reason, routine: result.routine });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.routines.run', { body: { error: 'Failed to start the routine.' }, distinctId: userId, workspaceId });
  }
}
