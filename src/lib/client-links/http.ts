import { NextResponse } from 'next/server';

/** Every refusal the client-links settings routes answer, with its status. */
const CLIENT_LINK_STATUS: Record<string, number> = {
  not_found: 404,
  forbidden: 403,
  client_links_require_agency: 402,
  invalid_name: 400,
  invalid_email: 400,
  invalid_scopes: 400,
  too_many: 409,
  expired: 410,
  unconfigured: 503,
};

// error-reporting: log-only — a refusal with a code the Client links section words
export function clientLinkRefusal(code: string): NextResponse {
  return NextResponse.json({ error: code, code }, { status: CLIENT_LINK_STATUS[code] ?? 400 });
}
