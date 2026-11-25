import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { serverErrorResponse } from '@/lib/api-error';
import { sendAdminNotice } from '@/lib/admin-notice';
import { getAdminDb } from '@/lib/firebase-admin';
import { callerIp, rateLimit } from '@/lib/rate-limit';
import { PARTNER_APPLICATIONS, parseApplication } from '@/lib/partners/application';

/**
 * POST /api/partners/apply — the application form on /partners (#3401).
 *
 * Records the application in `partner_applications` (server-only) and sends
 * Iker the admin notice through the existing PostHog workflow
 * (`admin-notice.ts`, prd only). Nothing is approved here: an admin reads it
 * and makes the account a partner by hand (`/api/admin/partners`).
 *
 * Public, so the contact form's three nuisance filters stand in front of the
 * write: a honeypot (`company`), a minimum fill time and a per-IP rate limit.
 */

export const dynamic = 'force-dynamic';

const MIN_FILL_MS = 3_000;
const RATE_LIMIT = { count: 3, windowMs: 10 * 60 * 1_000 };

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(
    // error-reporting: log-only — arbitrary bytes from an open endpoint.
    () => null
  )) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'invalid_body' }, { status: 400 });

  // Honeypot and fill time: a 200 that records nothing, so a bot learns nothing.
  if (typeof body.company === 'string' && body.company.trim()) return NextResponse.json({ ok: true });
  if (typeof body.elapsedMs !== 'number' || body.elapsedMs < MIN_FILL_MS) return NextResponse.json({ ok: true });

  const parsed = parseApplication(body);
  if (!parsed.ok) return NextResponse.json({ error: 'invalid_fields', field: parsed.field }, { status: 400 });

  const ip = callerIp(request.headers);
  if (ip) {
    const verdict = rateLimit(`partner-apply:${ip}`, RATE_LIMIT.count, RATE_LIMIT.windowMs);
    if (!verdict.allowed) {
      return NextResponse.json(
        { error: 'rate_limited' },
        { status: 429, headers: { 'Retry-After': String(verdict.retryAfterSeconds) } }
      );
    }
  }

  const locale = body.locale === 'es' ? 'es' : 'en';
  try {
    const application = parsed.value;
    const ref = await getAdminDb()
      .collection(PARTNER_APPLICATIONS)
      .add({ ...application, locale, status: 'new', createdAt: FieldValue.serverTimestamp() });
    await sendAdminNotice({
      kind: 'partner_application',
      subject: `🤝 Partner application from ${application.name}`,
      lines: [
        ['Name', application.name],
        ['Email', application.email],
        ['Where', application.link],
        ['Audience', application.audience],
        ['Language', locale],
        ['Application', ref.id],
      ],
      body: application.message || undefined,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.partners.apply', {
      body: { error: 'apply_failed' },
      fingerprint: 'partners:apply_failed',
    });
  }
}
