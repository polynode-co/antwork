import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { resolveNextSlot } from '@/lib/posts/next-slot';

/**
 * GET /api/socials/[accountId]/next-slot?workspaceId=…[&postId=…]
 *
 * The composer's "Add to queue": the account's next free posting slot, the
 * time MCP `schedule_post(scheduled_for="next_slot")` and the API's
 * `scheduledFor: "next_slot"` resolve to (`resolveNextSlot`). The composer
 * then schedules at it as it schedules any time, so the commit checks run
 * there as usual.
 *
 * An account with no slots of its own gets the same fallback as MCP and the
 * API (the workspace's preferred times, else the soonest time its limits
 * allow), named in `fallback.source`; the composer says which in its own copy
 * (#3272: the refusal was agent-facing, English and in UTC).
 *
 * 200: { at, slot, fallback? } | 409: { error: 'no_posting_slots' | 'no_free_slot', message }
 */
export async function GET(request: NextRequest, props: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await props.params;
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) return authResult;
    const url = new URL(request.url);
    const workspaceId = url.searchParams.get('workspaceId');
    if (!workspaceId) return NextResponse.json({ error: 'Missing workspaceId' }, { status: 400 });
    const account = (await getAdminDb().collection('social_accounts').doc(accountId).get()).data();
    if (!account || account.workspaceId !== workspaceId || !(await isWorkspaceMember(authResult.userId, workspaceId))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
    const next = await resolveNextSlot({
      workspaceId,
      accountId,
      platform: typeof account.platform === 'string' ? account.platform : undefined,
      ...(url.searchParams.get('postId') ? { postId: url.searchParams.get('postId')! } : {}),
      fallback: true,
    });
    // error-reporting: log-only — no slot set or none free, answered with a code the composer shows.
    if (!next.ok) return NextResponse.json({ error: next.code, message: next.message }, { status: 409 });
    return NextResponse.json({
      at: next.at.toISOString(),
      slot: next.slot,
      ...(next.fallback ? { fallback: { source: next.fallback.source } } : {}),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.next_slot', { body: { error: 'Failed to find the next slot' } });
  }
}
