import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { internalActorRefusal } from '@/lib/mcp/internal-actor';
import { isWorkspaceMember } from '@/lib/workspace-access';
import {
  deleteRecurrence,
  listRecurrences,
  recurrenceRefusalAnswer,
  setRecurrence,
  setRecurrenceStatus,
  type RecurrenceOutcome,
} from '@/lib/posts/recurrence/store';

/**
 * POST /api/internal/workspace/[workspaceId]/recurrence: the agent service's
 * door to recurring posts and the evergreen queue (OIDC auth). MCP
 * `update_post(repeat=…, evergreen=…)` and `list_posts(recurring=true)`.
 *
 * Body: { actorId, op: "set" | "list" | "pause" | "resume" | "stop", postId?,
 *         repeat?, evergreen?, evergreenPerWeek?, variants? }
 * → { recurrence } or { recurrences }; a refusal is
 *   { error: <code>, message, upgradeUrl? } with its status.
 */

function answer(outcome: RecurrenceOutcome) {
  if (outcome.ok) return NextResponse.json({ recurrence: outcome.recurrence });
  // error-reporting: log-only — a product refusal relayed to the model with its code.
  const a = recurrenceRefusalAnswer(outcome.refusal);
  return NextResponse.json(
    { error: a.code, message: a.message, ...(a.upgradeUrl ? { upgradeUrl: a.upgradeUrl, userMessage: a.message } : {}) },
    { status: a.status },
  );
}

// error-reporting: log-only — the agent sent a recurrence request without its op or post; refused with invalid_arguments, nothing written.
const invalid = (message: string) => NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body) return invalid('A JSON body is required.');
    const op = body.op;
    if (op === 'list') {
      // Reading is for any member; changing one schedules posts, so it takes `send_post`.
      if (typeof body.actorId !== 'string' || !(await isWorkspaceMember(body.actorId, workspaceId))) {
        // error-reporting: log-only — an actor outside the workspace, refused with a code.
        return NextResponse.json({ error: 'not_a_member', message: 'You are not a member of this workspace.' }, { status: 403 });
      }
      return NextResponse.json({ recurrences: await listRecurrences(workspaceId) });
    }
    const actorRefusal = await internalActorRefusal(body.actorId, workspaceId, 'send_post');
    if (actorRefusal) return actorRefusal;
    const actorId = body.actorId as string;

    const postId = typeof body.postId === 'string' ? body.postId : '';
    if (!postId) return invalid('post_id is required.');

    switch (op) {
      case 'set':
        if (body.evergreen !== undefined && typeof body.evergreen !== 'boolean') {
          return invalid('`evergreen` must be true or false.');
        }
        return answer(
          await setRecurrence({
            postId,
            actorId,
            workspaceId,
            ...('repeat' in body ? { repeat: body.repeat } : {}),
            ...(typeof body.evergreen === 'boolean' ? { evergreen: body.evergreen } : {}),
            ...('evergreenPerWeek' in body ? { evergreenPerWeek: body.evergreenPerWeek } : {}),
            ...('variants' in body ? { variants: body.variants } : {}),
            surface: 'mcp',
          }),
        );
      case 'pause':
      case 'resume':
        return answer(
          await setRecurrenceStatus({ id: postId, actorId, workspaceId, status: op === 'pause' ? 'paused' : 'active' }),
        );
      case 'stop':
        return answer(await deleteRecurrence({ id: postId, actorId, workspaceId }));
      default:
        return invalid('`op` must be one of: set, list, pause, resume, stop.');
    }
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.recurrence', {
      body: { error: 'Failed to update the recurring post.' },
      workspaceId,
    });
  }
}
