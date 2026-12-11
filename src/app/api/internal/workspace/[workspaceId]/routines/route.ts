import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import {
  createRoutine,
  deleteRoutine,
  listRoutines,
  runRoutineNow,
  updateRoutine,
  type PublicRoutine,
  type RoutineRefusal,
} from '@/lib/routines/routines';
import { describeRoutines } from '@/lib/routines/describe';

export const dynamic = 'force-dynamic';

/**
 * POST /api/internal/workspace/[workspaceId]/routines: the agent service's
 * door to Autopilot routines (OIDC auth), MCP `manage_routine`. The same
 * engine as the Autopilot page (`src/lib/routines/routines.ts`): membership,
 * role, plan limits and trigger validation all happen there.
 *
 * Body: { actorId, op: "list" | "get" | "create" | "update" | "pause" |
 *         "resume" | "delete" | "run_now", routineId?, fields? }
 * → { routines } | { routine } | { deleted } | { outcome, reason, routine };
 *   a refusal is { error: <code>, message, param?, upgradeUrl?, nextStep? }.
 *
 * `manage_routine` sends no Claude routine token (the user pastes it on the
 * routine's page); a stored one is never answered back: routines carry only
 * its last four characters.
 */

const OPS = new Set(['list', 'get', 'create', 'update', 'pause', 'resume', 'delete', 'run_now']);

/**
 * A Claude routine's trigger URL and token are pasted by the user on the
 * routine's page, never handed to a tool: the token is Anthropic's credential,
 * and `manage_routine` refuses a trigger that carries one before it gets here.
 */
const CLAUDE_TRIGGER_STEP =
  'A Claude routine trigger is connected by the user on the routine\'s page in Antwork (Runs from: Claude routine), where they paste its URL and token themselves; no tool takes them. The routine saves with trigger {kind: "own_scheduler"}, with setup.prompt as the text of the AI\'s own scheduled task.';

function refusal(r: RoutineRefusal) {
  const status =
    r.code === 'routine_not_found' || r.code === 'workspace_not_found'
      ? 404
      : r.code === 'role_forbidden'
        ? 403
        : r.code === 'routine_limit_reached' || r.code === 'trigger_requires_upgrade'
          ? 402
          : 409;
  const nextStep =
    r.param === 'trigger.token' || r.param === 'trigger.fireUrl'
      ? CLAUDE_TRIGGER_STEP
      : r.upgradeUrl
        ? `Tell the user, with the link: ${r.upgradeUrl}`
        : undefined;
  // error-reporting: log-only — a product refusal (plan, validation, role) relayed to the model with its code.
  return NextResponse.json(
    {
      error: r.code,
      message: r.message,
      ...(r.param ? { param: r.param } : {}),
      ...(r.upgradeUrl ? { upgradeUrl: r.upgradeUrl } : {}),
      ...(nextStep ? { nextStep } : {}),
    },
    { status },
  );
}

// error-reporting: log-only — the agent sent a malformed request; refused with invalid_arguments, nothing written.
const invalid = (message: string) => NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

async function one(routine: PublicRoutine) {
  const [described] = await describeRoutines([routine]);
  return described;
}

export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let actorId: string | undefined;
  try {
    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body) return invalid('A JSON body is required.');
    if (typeof body.actorId !== 'string' || !body.actorId) return invalid('actorId is required.');
    actorId = body.actorId;
    const op = typeof body.op === 'string' ? body.op : '';
    if (!OPS.has(op)) return invalid(`op must be one of ${[...OPS].join(', ')}.`);
    const routineId = typeof body.routineId === 'string' ? body.routineId : '';
    if (op !== 'list' && op !== 'create' && !routineId) return invalid('routine_id is required.');
    const fields = body.fields && typeof body.fields === 'object' ? (body.fields as Record<string, unknown>) : {};

    switch (op) {
      case 'list':
      case 'get': {
        const listed = await listRoutines(actorId, workspaceId);
        if (!listed.ok) return refusal(listed);
        if (op === 'list') return NextResponse.json({ routines: await describeRoutines(listed.routines) });
        const found = listed.routines.find((r) => r.id === routineId);
        if (!found) {
          // error-reporting: log-only — a routine id not in this workspace, refused with a code.
          return NextResponse.json(
            { error: 'routine_not_found', message: `No routine \`${routineId}\` in this workspace.`, nextStep: 'Call manage_routine(action="list") for the ids.' },
            { status: 404 },
          );
        }
        return NextResponse.json({ routine: await one(found) });
      }
      case 'create': {
        const created = await createRoutine(actorId, workspaceId, fields);
        if (!created.ok) return refusal(created);
        return NextResponse.json({ routine: await one(created.routine) }, { status: 201 });
      }
      case 'update':
      case 'pause':
      case 'resume': {
        const input = op === 'update' ? fields : { status: op === 'pause' ? 'paused' : 'active' };
        const updated = await updateRoutine(actorId, workspaceId, routineId, input);
        if (!updated.ok) return refusal(updated);
        return NextResponse.json({ routine: await one(updated.routine) });
      }
      case 'delete': {
        const deleted = await deleteRoutine(actorId, workspaceId, routineId);
        if (!deleted.ok) return refusal(deleted);
        return NextResponse.json({ deleted: routineId });
      }
      case 'run_now': {
        const ran = await runRoutineNow(actorId, workspaceId, routineId);
        if (!ran.ok) {
          if (ran.code === 'trigger_unavailable') {
            const listed = await listRoutines(actorId, workspaceId);
            const r = listed.ok ? listed.routines.find((x) => x.id === routineId) : undefined;
            // error-reporting: log-only — an own-schedule routine cannot be started by Antwork; the model gets its prompt instead.
            return NextResponse.json(
              {
                error: 'trigger_unavailable',
                message: ran.message,
                nextStep: 'Run it yourself now: follow setup.prompt in this conversation (get_post_context with routine_id, then routine.instructions).',
                ...(r ? { routine: await one(r) } : {}),
              },
              { status: 409 },
            );
          }
          return refusal(ran);
        }
        return NextResponse.json({
          outcome: ran.outcome,
          reason: ran.reason,
          routine: ran.routine ? await one(ran.routine) : null,
        });
      }
    }
    return invalid('Unknown op.');
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.routines', {
      body: { error: 'Failed to manage the routine.' },
      distinctId: actorId,
      workspaceId,
    });
  }
}
