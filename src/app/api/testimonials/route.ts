import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { EmailService } from '@/services/email-service';
import { callerIp, rateLimit } from '@/lib/rate-limit';
import { getAdminDb } from '@/lib/firebase-admin';
import { TESTIMONIALS_COLLECTION, type TestimonialDoc } from '@/lib/testimonials';
import { TESTIMONIAL_LIMITS, type TestimonialField } from '@/lib/testimonial-limits';

/**
 * Testimonial submission.
 *
 * Public and unauthenticated, and the text it accepts is destined for the
 * landing page — so it carries the same three cheap checks as the contact form
 * (`src/app/api/contact/route.ts`), in increasing order of cost:
 *
 * 1. A honeypot field the form renders hidden. A human never fills it.
 * 2. A minimum fill time. Writing a testimonial takes longer than a script does.
 * 3. A per-IP rate limit, held in this instance's memory.
 *
 * None of the three is a security boundary. The boundary is `approved: false`:
 * nothing submitted here reaches production until it is approved through the
 * admin route, so the worst a flood achieves is junk in a collection nobody
 * renders. That is the whole reason this endpoint can stay open to strangers.
 */

export const dynamic = 'force-dynamic';

/** A testimonial takes longer to write than a contact message. */
const MIN_FILL_MS = 5_000;

const RATE_LIMIT = { count: 3, windowMs: 30 * 60 * 1_000 };

/** Deliberately loose; see the note in the contact route. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@.]+\.[^\s@]+$/;

type Body = {
  name?: unknown;
  email?: unknown;
  role?: unknown;
  company?: unknown;
  linkUrl?: unknown;
  text?: unknown;
  rating?: unknown;
  /** Honeypot. Rendered hidden; anything here means a bot filled it. */
  website?: unknown;
  /** Milliseconds between the form mounting and the visitor submitting. */
  elapsedMs?: unknown;
  locale?: unknown;
};

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Empty is allowed for every optional field; a value present must still fit. */
function firstInvalidField(f: {
  name: string;
  email: string;
  role: string;
  company: string;
  linkUrl: string;
  text: string;
  rating: number | null;
}): TestimonialField | null {
  if (!f.name || f.name.length > TESTIMONIAL_LIMITS.name.max) return 'name';
  // Optional: we ask so we can follow up before publishing, but a person who
  // would rather not leave one should still be able to say something nice.
  if (f.email && (f.email.length > TESTIMONIAL_LIMITS.email.max || !EMAIL_SHAPE.test(f.email)))
    return 'email';
  if (f.role.length > TESTIMONIAL_LIMITS.role.max) return 'role';
  if (f.company.length > TESTIMONIAL_LIMITS.company.max) return 'company';
  if (f.linkUrl.length > TESTIMONIAL_LIMITS.linkUrl.max) return 'linkUrl';
  if (f.text.length < TESTIMONIAL_LIMITS.text.min || f.text.length > TESTIMONIAL_LIMITS.text.max)
    return 'text';
  if (f.rating !== null && !(Number.isInteger(f.rating) && f.rating >= 1 && f.rating <= 5))
    return 'rating';
  return null;
}

export async function POST(request: NextRequest) {
  let body: Body;
  try {
    body = await request.json();
  } catch {
    // error-reporting: log-only — arbitrary bytes from an open endpoint.
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  // 1. Honeypot. Answer 200 rather than 400: a bot that learns which shape gets
  // rejected can adapt, and there is no human on the other end to inform.
  if (str(body.website)) {
    return NextResponse.json({ ok: true });
  }

  // 2. Fill time.
  const elapsedMs = typeof body.elapsedMs === 'number' ? body.elapsedMs : 0;
  if (elapsedMs < MIN_FILL_MS) {
    return NextResponse.json({ ok: true });
  }

  const name = str(body.name);
  const email = str(body.email);
  const role = str(body.role);
  const company = str(body.company);
  const linkUrl = str(body.linkUrl);
  const text = str(body.text);
  const rating = typeof body.rating === 'number' ? body.rating : null;
  const locale = str(body.locale) === 'es' ? 'es' : 'en';

  const invalid = firstInvalidField({ name, email, role, company, linkUrl, text, rating });
  if (invalid) {
    return NextResponse.json({ error: 'invalid_fields', field: invalid }, { status: 400 });
  }

  // 3. Rate limit. A caller we cannot identify gets its own bucket rather than
  // a shared one, so unidentified callers cannot lock each other out.
  const ip = callerIp(request.headers);
  if (ip) {
    const verdict = rateLimit(`testimonial:${ip}`, RATE_LIMIT.count, RATE_LIMIT.windowMs);
    if (!verdict.allowed) {
      return NextResponse.json(
        { error: 'rate_limited' },
        { status: 429, headers: { 'Retry-After': String(verdict.retryAfterSeconds) } }
      );
    }
  }

  const doc: TestimonialDoc = {
    text,
    rating,
    name,
    role: role || null,
    company: company || null,
    linkUrl: linkUrl || null,
    email: email || null,
    locale,
    source: 'form',
    // The gate. Never true on this path, whatever the body said.
    approved: false,
    createdAt: new Date(),
    approvedAt: null,
  };

  try {
    const ref = await getAdminDb().collection(TESTIMONIALS_COLLECTION).add(doc);

    // Best-effort: the testimonial is already saved, and a failed notification
    // must not tell the visitor their words were lost. Approval is a pull —
    // the admin list route — not a push, so the email is a convenience.
    await EmailService.sendTestimonialNotification({
      id: ref.id,
      name,
      email: email || null,
      role: role || null,
      company: company || null,
      rating,
      text,
    })
      // error-reporting: log-only — the testimonial is already saved and the
      // visitor has been told so. `sendTestimonialNotification` reports its own
      // failures with frames; this catch only stops a mail problem from
      // turning a successful submission into a 500.
      .catch(() => {});

    return NextResponse.json({ ok: true });
  } catch (error) {
    // `$exception`: the visitor wrote something and was told it arrived. The
    // causes are all ours — Firestore credentials, rules, quota.
    //
    // Fingerprint carries no id, so recurrences stack on one issue.
    return serverErrorResponse(error, 'api.testimonials.submit', {
      body: { error: 'save_failed' },
      fingerprint: 'testimonial:save_failed',
    });
  }
}
