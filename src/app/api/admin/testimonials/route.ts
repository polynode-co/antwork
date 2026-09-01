import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAdminToken } from '@/lib/admin-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { TESTIMONIALS_COLLECTION, type TestimonialDoc } from '@/lib/testimonials';
import { TESTIMONIAL_LIMITS } from '@/lib/testimonial-limits';

/**
 * Operator view of the testimonial queue, and the manual-entry path.
 *
 * Manual entry is an intake of its own: praise that arrives as a reply to an
 * email or a DM, not as a form submission, becomes a card this way once the
 * person has said we may use it.
 *
 * GET  — list, newest first. `?pending=1` for the ones awaiting a decision.
 * POST — create, `source: 'manual'`, approved unless `approved: false` is sent.
 *
 * Both require `ADMIN_API_TOKEN`.
 */

export const dynamic = 'force-dynamic';

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function unauthorized() {
  return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
}

export async function GET(request: NextRequest) {
  if (!verifyAdminToken(request)) return unauthorized();

  const pendingOnly = request.nextUrl.searchParams.get('pending') === '1';

  try {
    const db = getAdminDb();
    const snapshot = pendingOnly
      ? await db
          .collection(TESTIMONIALS_COLLECTION)
          .where('approved', '==', false)
          .orderBy('createdAt', 'desc')
          .limit(100)
          .get()
      : await db
          .collection(TESTIMONIALS_COLLECTION)
          .orderBy('createdAt', 'desc')
          .limit(100)
          .get();

    return NextResponse.json({
      count: snapshot.size,
      testimonials: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.admin.testimonials.list', {
      body: { error: 'list_failed' },
      fingerprint: 'testimonial:admin_list_failed',
    });
  }
}

export async function POST(request: NextRequest) {
  if (!verifyAdminToken(request)) return unauthorized();

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    // error-reporting: log-only — a malformed body on an operator endpoint is
    // a bad curl, not a defect. Nothing here would change on our side.
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  const name = str(body.name);
  const text = str(body.text);
  if (!name || name.length > TESTIMONIAL_LIMITS.name.max) {
    return NextResponse.json({ error: 'invalid_fields', field: 'name' }, { status: 400 });
  }
  // The length floor is not applied here. It exists to stop a stranger
  // submitting "great!"; an operator transcribing a real quote is trusted, and
  // some of the best ones are short.
  if (!text || text.length > TESTIMONIAL_LIMITS.text.max) {
    return NextResponse.json({ error: 'invalid_fields', field: 'text' }, { status: 400 });
  }

  const rating = typeof body.rating === 'number' ? body.rating : null;
  if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) {
    return NextResponse.json({ error: 'invalid_fields', field: 'rating' }, { status: 400 });
  }

  // Entered by us, so approved by default — but `approved: false` still parks
  // it in the queue when the person has not confirmed we may publish yet.
  const approved = body.approved !== false;

  const doc: TestimonialDoc = {
    text,
    rating,
    name,
    role: str(body.role) || null,
    company: str(body.company) || null,
    linkUrl: str(body.linkUrl) || null,
    email: str(body.email) || null,
    // Manual entries have no account behind them; that is the point of the
    // path, and `uid: null` is what records it.
    uid: null,
    locale: str(body.locale) === 'es' ? 'es' : 'en',
    source: 'manual',
    approved,
    createdAt: new Date(),
    approvedAt: approved ? new Date() : null,
  };

  try {
    const ref = await getAdminDb().collection(TESTIMONIALS_COLLECTION).add(doc);
    return NextResponse.json({ ok: true, id: ref.id, approved });
  } catch (error) {
    return serverErrorResponse(error, 'api.admin.testimonials.create', {
      body: { error: 'create_failed' },
      fingerprint: 'testimonial:admin_create_failed',
    });
  }
}
