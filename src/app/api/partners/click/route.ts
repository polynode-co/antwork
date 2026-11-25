import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { callerIp, rateLimit } from '@/lib/rate-limit';
import { getActivePartner } from '@/lib/partners/attribution';
import {
  PARTNER_COOKIE,
  PARTNER_COOKIE_MAX_AGE_S,
  encodePartnerCookie,
  normalizePartnerSlug,
  parsePartnerCookie,
} from '@/lib/partners/partner-code';

/**
 * POST /api/partners/click `{ slug }` → 204
 *
 * A visit on a partner link (`?via=<slug>`), sent by the page once it runs
 * (`partner-visit.ts`), so a crawler that runs no script is no click. The
 * first one in a browser counts as the partner's click and sets `aw_partner`
 * (`<slug>.<time>`, 90 days, no identifier), which the signup reads to
 * attribute the account (`recordPartnerSignup`). First touch: a browser that
 * already carries a live click keeps it, and counts no second click.
 *
 * Always 204, whatever the slug: the page never waits on it, and an unknown
 * slug learns nothing.
 */

export const dynamic = 'force-dynamic';

const RATE_LIMIT = { count: 20, windowMs: 10 * 60 * 1_000 };

export async function POST(request: NextRequest) {
  const done = new NextResponse(null, { status: 204 });
  const body = (await request.json().catch(
    // error-reporting: log-only — an unreadable body is no click.
    () => null
  )) as { slug?: unknown } | null;
  const slug = normalizePartnerSlug(body?.slug);
  if (!slug) return done;

  const nowMs = Date.now();
  if (parsePartnerCookie(request.cookies.get(PARTNER_COOKIE)?.value, nowMs)) return done;

  const ip = callerIp(request.headers);
  if (ip && !rateLimit(`partner-click:${ip}`, RATE_LIMIT.count, RATE_LIMIT.windowMs).allowed) return done;

  try {
    const partner = await getActivePartner(slug);
    if (!partner) return done;
    await getAdminDb().collection('partners').doc(slug).update({ clicks: FieldValue.increment(1) });
    const response = new NextResponse(null, { status: 204 });
    response.cookies.set(PARTNER_COOKIE, encodePartnerCookie(slug, nowMs), {
      maxAge: PARTNER_COOKIE_MAX_AGE_S,
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
    });
    return response;
  } catch (error) {
    return serverErrorResponse(error, 'api.partners.click', { body: { error: 'click_failed' } });
  }
}
