import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember, workspaceBillingOwner } from '@/lib/workspace-access';
import { postContext } from '@/lib/posts/post-context';
import { getPostQuotaSnapshot } from '@/lib/quota-helpers';
import { getAdminDb } from '@/lib/firebase-admin';
import { resolveBillingModel } from '@/lib/billing/billing-model';
import { trialNotice } from '@/lib/billing/trial-notice';
import { openRoutineRun, type RoutineRunContext } from '@/lib/routines/routines';

// error-reporting: log-only — a malformed request from the agent, refused with
// a code; nothing was read.
const invalid = (message: string) => NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

/**
 * POST /api/internal/workspace/[workspaceId]/post-context
 *
 * Called by the agent service (OIDC auth) for MCP `get_post_context` once
 *: `postContext` in `src/lib/posts/post-context.ts`,
 * every read of the drafting bundle in one call.
 *
 * Body: { actorId, platform?, accountId?, accountIds?, routineId?, client? }
 * With `routineId` (MCP `get_post_context(routine_id=…)`): opens or joins that
 * routine's run (`openRoutineRun`), adds `routine` (brief, mode, limits, what
 * is queued, the last run, instructions) to the bundle, and, when no account
 * was named, reads the routine's accounts.
 * 200:  { result } — the bundle, or the error the tool returns as it is
 *       (`account_ambiguous`, no active account, …). The agent adds
 *       `mediaFirst`, its stamps and the first-draft hint to a bundle.
 *       A bundle carries `postQuota` only when the workspace owner's plan caps
 *       posts a month (Free on the plans); the agent adds its `upgradeUrl`.
 *       `trialNotice` rides along in the trial's last days and the week after.
 */

/**
 * `postQuota` for the bundle: the billing owner's monthly position, from the
 * same snapshot schedule and publish enforce. Nothing for an uncapped plan or
 * an unreliable count, so the model is not told about a limit that is not
 * there. Advisory: enforcement happens at schedule and publish time.
 */
async function postQuotaContext(workspaceId: string, actorId: string): Promise<Record<string, unknown>> {
  try {
    const quota = await getPostQuotaSnapshot(await workspaceBillingOwner(workspaceId, actorId));
    if (quota.limit === null || quota.indexUnavailable) return {};
    return {
      postQuota: {
        used: quota.used,
        limit: quota.limit,
        remaining: quota.remaining,
        cycleStart: quota.cycle.start.toISOString(),
        cycleEnd: quota.cycle.end.toISOString(),
        // These figures are this month's. Planning a later month draws on that
        // month's own count, which this does not show (#3603).
        countedBy: 'the month each post is dated in; these figures are for the current month only',
      },
    };
  } catch (error) {
    // error-reporting: log-only — advisory context; the refusal at schedule
    // time is the enforcement.
    console.warn('[post-context] quota lookup failed:', error instanceof Error ? error.message : error);
    return {};
  }
}
/**
 * `trialNotice` for the bundle: the trial's end, in its last days and the week
 * after (`trial-notice.ts`). Only when the actor owns the workspace's billing,
 * because a member cannot choose the owner's plan. Advisory, as the quota.
 */
async function trialNoticeContext(workspaceId: string, actorId: string): Promise<Record<string, unknown>> {
  try {
    if ((await workspaceBillingOwner(workspaceId, actorId)) !== actorId) return {};
    const snap = await getAdminDb().collection('users').doc(actorId).get();
    const user = snap.data();
    const createdAtMs = snap.createTime ? snap.createTime.toMillis() : null;
    if (!user || resolveBillingModel(user.billingModel, createdAtMs) !== 'plans') return {};
    const notice = await trialNotice(actorId, user, Date.now(), createdAtMs, workspaceId);
    return notice ? { trialNotice: notice } : {};
  } catch (error) {
    // error-reporting: log-only — advisory context; the emails and the
    // refusals at schedule time still say it.
    console.warn('[post-context] trial notice failed:', error instanceof Error ? error.message : error);
    return {};
  }
}

export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body.actorId !== 'string' || !body.actorId) return invalid('actorId is required.');
    for (const field of ['platform', 'accountId'] as const) {
      if (body[field] != null && typeof body[field] !== 'string') return invalid(`${field} must be a string.`);
    }
    if (body.accountIds != null && !Array.isArray(body.accountIds)) return invalid('accountIds must be a list.');
    if (body.routineId != null && (typeof body.routineId !== 'string' || !body.routineId)) return invalid('routineId must be a string.');
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    let routine: RoutineRunContext | null = null;
    if (typeof body.routineId === 'string') {
      const opened = await openRoutineRun({
        routineId: body.routineId,
        workspaceId,
        actorId: body.actorId,
        client: typeof body.client === 'string' ? body.client : null,
      });
      // error-reporting: log-only — a paused or unknown routine is the answer the tool relays.
      if (!opened.ok) return NextResponse.json({ result: { error: opened.code, message: opened.message } });
      routine = opened.context;
    }
    const named = body.platform != null || body.accountId != null || body.accountIds != null;
    const result = await postContext({
      workspaceId,
      actorId: body.actorId,
      platform: (body.platform as string | null | undefined) ?? null,
      accountId: (body.accountId as string | null | undefined) ?? null,
      accountIds: routine && !named ? routine.routine.accountIds : ((body.accountIds as unknown[] | null | undefined) ?? null),
    });
    if ('error' in result) return NextResponse.json({ result: routine ? { ...result, routine } : result });
    const [quota, notice] = await Promise.all([
      postQuotaContext(workspaceId, body.actorId),
      trialNoticeContext(workspaceId, body.actorId),
    ]);
    return NextResponse.json({ result: { ...quota, ...notice, ...result, ...(routine ? { routine } : {}) } });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.post_context', {
      body: { error: 'Failed to build the drafting context.' },
      workspaceId,
    });
  }
}
