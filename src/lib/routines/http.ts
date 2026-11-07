import { NextResponse } from 'next/server';
import type { RoutineRefusal } from './routines';

/** A refusal in the first-party routes' shape (`{ error, code }`) for the Routines page. */
export function routineAppRefusal(r: RoutineRefusal): NextResponse {
  const status =
    r.code === 'routine_not_found' || r.code === 'workspace_not_found'
      ? 404
      : r.code === 'role_forbidden'
        ? 403
        : r.code === 'routine_limit_reached'
          ? 402
          : 400;
  return NextResponse.json(
    { error: r.message, code: r.code, param: r.param ?? null, ...(r.upgradeUrl ? { upgradeUrl: r.upgradeUrl } : {}) },
    { status },
  );
}

/**
 * The same refusal for the agent service: the machine code in `error`, so
 * `nextjs_client` raises it as an `InternalRefusal` the tool relays.
 */
export function routineAgentRefusal(r: RoutineRefusal): NextResponse {
  return NextResponse.json(
    { error: r.code, message: r.message, ...(r.upgradeUrl ? { upgradeUrl: r.upgradeUrl } : {}) },
    { status: r.code === 'routine_not_found' ? 404 : 409 },
  );
}
