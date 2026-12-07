import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { sendAdminNotice } from '@/lib/admin-notice';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { rateLimit } from '@/lib/rate-limit';
import { getAdminDb } from '@/lib/firebase-admin';
import { TESTIMONIALS_COLLECTION, type TestimonialDoc } from '@/lib/testimonials';
import { TESTIMONIAL_LIMITS, type TestimonialField } from '@/lib/testimonial-limits';
import { TESTIMONIAL_SITE } from '@/lib/billing/review-bonus';
import { grantReviewBonus } from '@/lib/billing/review-bonus-server';
import { reportServerError } from '@/lib/server-error-reporting';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';

/**
 * Testimonial submission. Signed in only.
 *
 * This used to be a public form behind a honeypot, a fill timer and a per-IP
 * rate limit. Requiring a session replaces all three with something stronger
 * and simpler: the words on the landing page now provably come from an account
 * with real usage behind it, rather than from anyone who found the URL. An
 * anonymous form cannot tell a customer from a competitor.
 *
 * It also makes the form shorter rather than longer. The email is taken from
 * the verified token and never from the body, and the name defaults to the
 * profile, so the only thing anyone has to write is the testimonial itself.
 *
 * The document ID is the user's UID, so a person has exactly one testimonial.
 * Submitting again replaces it and returns it to the review queue, which is
 * both the natural "edit mine" behaviour and the reason no duplicate handling
 * is needed anywhere else.
 *
 * People who are not users - someone who churned, or praise from a tweet -
 * come in through the admin route as `source: 'manual'`.
 */

export const dynamic = 'force-dynamic';

/**
 * Not an anti-abuse control: a session is that. This only bounds a runaway
 * client from spending Firestore writes in a loop.
 */
const RATE_LIMIT = { count: 10, windowMs: 10 * 60 * 1_000 };

type Body = {
  name?: unknown;
  role?: unknown;
  company?: unknown;
  linkUrl?: unknown;
  text?: unknown;
  rating?: unknown;
  locale?: unknown;
};

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function firstInvalidField(f: {
  name: string;
  role: string;
  company: string;
  linkUrl: string;
  text: string;
  rating: number | null;
}): TestimonialField | null {
  if (!f.name || f.name.length > TESTIMONIAL_LIMITS.name.max) return 'name';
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
  const auth = await verifyAuthOrRespond(request);
  if (auth instanceof NextResponse) return auth;
  const { userId } = auth;

  let body: Body;
  try {
    body = await request.json();
  } catch {
    // error-reporting: log-only — a malformed body is the caller's problem and
    // there is no line of our code anyone would change on the strength of it.
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  const verdict = rateLimit(`testimonial:${userId}`, RATE_LIMIT.count, RATE_LIMIT.windowMs);
  if (!verdict.allowed) {
    return NextResponse.json(
      { error: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(verdict.retryAfterSeconds) } }
    );
  }

  const name = str(body.name);
  const role = str(body.role);
  const company = str(body.company);
  const linkUrl = str(body.linkUrl);
  const text = str(body.text);
  const rating = typeof body.rating === 'number' ? body.rating : null;
  const locale = str(body.locale) === 'es' ? 'es' : 'en';

  const invalid = firstInvalidField({ name, role, company, linkUrl, text, rating });
  if (invalid) {
    return NextResponse.json({ error: 'invalid_fields', field: invalid }, { status: 400 });
  }

  try {
    const db = getAdminDb();

    // The address comes from the account, never from the body. It is only ever
    // used to follow up before publishing, and is never rendered.
    const profile = await db.collection('users').doc(userId).get();
    const email = str(profile.data()?.email) || null;

    const doc: TestimonialDoc = {
      text,
      rating,
      name,
      role: role || null,
      company: company || null,
      linkUrl: linkUrl || null,
      email,
      uid: userId,
      locale,
      source: 'form',
      // The gate, and the reason an edit is safe: any change goes back to the
      // queue rather than silently republishing different words.
      approved: false,
      createdAt: new Date(),
      approvedAt: null,
    };

    await db.collection(TESTIMONIALS_COLLECTION).doc(userId).set(doc);

    // The review bonus (`billing/review-bonus.ts`): a trial user who writes
    // one gets more trial days, once, whatever the words or the rating say.
    // A failure here never fails the testimonial, which is already saved.
    let reviewBonus: { trialEndsAt: string } | null = null;
    try {
      const granted = await grantReviewBonus(userId, { site: TESTIMONIAL_SITE, link: null });
      if (granted.ok) reviewBonus = { trialEndsAt: new Date(granted.trialEndsAt).toISOString() };
    } catch (error) {
      await reportServerError(error, 'api.testimonials.review_bonus', { distinctId: userId });
    }
    await captureServer(userId, EVENTS.TESTIMONIAL_SUBMITTED, {
      rating,
      locale,
      review_bonus: reviewBonus !== null,
    });

    // The heads-up to Iker, through PostHog (`admin-notice.ts`), with the full
    // text: "is this real and do I want it on the landing page" is answerable
    // from the email. It ends with the exact command that publishes it:
    // approval is a token-guarded POST rather than a link, so a mail scanner
    // prefetching a URL can never publish a stranger's words. Never throws.
    const appUrl = process.env.APP_URL || 'https://antwork.io';
    await sendAdminNotice({
      kind: 'testimonial_submitted',
      subject: `💬 New testimonial from ${name}`,
      lines: [
        ['Name', name],
        ['Role', [role, company].filter(Boolean).join(', ')],
        ['Rating', rating ? '★'.repeat(rating) + '☆'.repeat(5 - rating) : null],
        ['Contact', email],
      ],
      body: [
        text,
        '',
        'Publish it:',
        `curl -X POST ${appUrl}/api/admin/testimonials/${userId} \\`,
        '  -H "x-admin-token: $ADMIN_API_TOKEN" \\',
        '  -H "Content-Type: application/json" \\',
        `  -d '{"action":"approve"}'`,
      ].join('\n'),
    });

    return NextResponse.json({ ok: true, reviewBonus });
  } catch (error) {
    // `$exception`: someone wrote something and was told it arrived. The causes
    // are all ours — Firestore credentials, rules, quota.
    return serverErrorResponse(error, 'api.testimonials.submit', {
      body: { error: 'save_failed' },
      fingerprint: 'testimonial:save_failed',
    });
  }
}
