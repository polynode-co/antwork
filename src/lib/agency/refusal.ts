import { NextResponse } from 'next/server';

/**
 * The all-clients routes' answer to a caller `agencyAccess` turned away.
 *
 * error-reporting: log-only — both are product outcomes: an owner without
 * Agency (403, the page links to the plan) and an editor (404, nothing here
 * is theirs).
 */
export function agencyRefusal(reason: 'upgrade' | 'not_found'): NextResponse {
  if (reason === 'upgrade') {
    return NextResponse.json(
      { error: 'The all-clients view is part of the Agency plan.', code: 'all_clients_require_agency' },
      { status: 403 }
    );
  }
  return NextResponse.json({ error: 'Not found', code: 'not_found' }, { status: 404 });
}
