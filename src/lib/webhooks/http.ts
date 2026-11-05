import { NextResponse } from 'next/server';
import type { WebhookRefusal } from './endpoints';

/**
 * A refusal in the first-party routes' shape (`{ error, code }`) for the
 * Developer page, which shows `error` and branches on nothing else.
 */
export function webhookAppRefusal(r: WebhookRefusal): NextResponse {
  const status =
    r.code === 'webhook_not_found' || r.code === 'workspace_not_found'
      ? 404
      : r.code === 'role_forbidden'
        ? 403
        : r.code === 'webhook_limit'
          ? 409
          : r.code === 'webhooks_requires_upgrade'
            ? 402
            : 400;
  return NextResponse.json({ error: r.message, code: r.code, param: r.param ?? null }, { status });
}
