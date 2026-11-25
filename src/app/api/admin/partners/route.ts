import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAdminToken } from '@/lib/admin-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { makePartner } from '@/lib/partners/make-partner';
import { PARTNER_APPLICATIONS } from '@/lib/partners/application';

/**
 * Partner admin (#3401), `ADMIN_API_TOKEN` only.
 *
 * GET  → `{ partners: [{ slug, uid, active, clicks }], applications: [...] }`,
 *        the newest 100 applications from /partners.
 * POST `{ slug, uid? | email? }` → make that account a partner. Its link is
 *        `/?via=<slug>` and its code `<slug>`. 409 with a `reason` when the slug
 *        is taken, the account has another slug or is attributed to a partner.
 */

export const dynamic = 'force-dynamic';

const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 });

export async function GET(request: NextRequest) {
  if (!verifyAdminToken(request)) return unauthorized();
  try {
    const db = getAdminDb();
    const [partners, applications] = await Promise.all([
      db.collection('partners').get(),
      db.collection(PARTNER_APPLICATIONS).orderBy('createdAt', 'desc').limit(100).get(),
    ]);
    return NextResponse.json({
      partners: partners.docs.map((d) => ({
        slug: d.id,
        uid: d.get('uid'),
        active: d.get('active') !== false,
        clicks: d.get('clicks') ?? 0,
      })),
      applications: applications.docs.map((d) => ({ id: d.id, ...d.data() })),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.admin.partners.list', { body: { error: 'list_failed' } });
  }
}

export async function POST(request: NextRequest) {
  if (!verifyAdminToken(request)) return unauthorized();
  const body = (await request.json().catch(
    // error-reporting: log-only — the admin's own malformed request.
    () => null
  )) as { slug?: unknown; uid?: unknown; email?: unknown } | null;
  const uid = typeof body?.uid === 'string' && body.uid.trim() ? body.uid.trim() : undefined;
  const email = typeof body?.email === 'string' && body.email.trim() ? body.email.trim() : undefined;
  if (!uid && !email) return NextResponse.json({ error: 'uid_or_email_required' }, { status: 400 });
  try {
    const result = await makePartner({ uid, email, slug: body?.slug });
    if (!result.ok) {
      const status = result.reason === 'invalid_slug' ? 400 : result.reason === 'no_user' ? 404 : 409;
      return NextResponse.json({ error: result.reason }, { status });
    }
    const base = (process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
    return NextResponse.json({ ...result, link: `${base}/?via=${result.slug}`, code: result.slug });
  } catch (error) {
    return serverErrorResponse(error, 'api.admin.partners.make', { body: { error: 'make_failed' } });
  }
}
