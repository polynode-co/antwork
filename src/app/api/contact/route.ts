import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { EmailService } from '@/services/email-service';
import { callerIp, rateLimit } from '@/lib/rate-limit';
import { CONTACT_LIMITS, CONTACT_TOPICS, type ContactField } from '@/lib/contact-limits';

/**
 * Contact form delivery.
 *
 * Public and unauthenticated, which is the whole design problem: this is a way
 * for anyone on the internet to put text in the founder's inbox. Three cheap
 * checks stand in front of the send, in increasing order of cost:
 *
 * 1. A honeypot field the form renders hidden. A human never fills it.
 * 2. A minimum fill time. A script that POSTs straight through does not spend
 *    seconds typing.
 * 3. A per-IP rate limit, held in this instance's memory. See `rate-limit.ts`
 *    for why it is not Firestore-backed.
 *
 * None of the three is a security boundary on its own, and together they are
 * still only a nuisance filter — the honest ceiling for a form that has to stay
 * open to strangers. What they buy is that casual abuse costs the sender
 * something and costs us nothing.
 */

export const dynamic = 'force-dynamic';

const TOPICS = new Set<string>(CONTACT_TOPICS);

/** Enough typing to be a person, low enough not to trip a fast real user. */
const MIN_FILL_MS = 3_000;

const RATE_LIMIT = { count: 3, windowMs: 10 * 60 * 1_000 };

/**
 * Deliberately loose. Address validity is Resend's problem and ultimately the
 * mail system's; this only rejects shapes that cannot be an address at all, so
 * a real person with an unusual domain is never turned away.
 */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@.]+\.[^\s@]+$/;

type Body = {
  name?: unknown;
  email?: unknown;
  subject?: unknown;
  message?: unknown;
  type?: unknown;
  /** Honeypot. Rendered hidden; anything here means a bot filled it. */
  company?: unknown;
  /** Milliseconds between the form mounting and the visitor submitting. */
  elapsedMs?: unknown;
};

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function firstInvalidField(f: {
  name: string; email: string; subject: string; message: string; type: string;
}): ContactField | null {
  if (!f.name || f.name.length > CONTACT_LIMITS.name.max) return 'name';
  if (!f.email || f.email.length > CONTACT_LIMITS.email.max || !EMAIL_SHAPE.test(f.email)) return 'email';
  if (!f.subject || f.subject.length > CONTACT_LIMITS.subject.max) return 'subject';
  if (f.message.length < CONTACT_LIMITS.message.min || f.message.length > CONTACT_LIMITS.message.max) return 'message';
  if (!TOPICS.has(f.type)) return 'type';
  return null;
}

export async function POST(request: NextRequest) {
  let body: Body;
  try {
    body = await request.json();
  } catch {
    // error-reporting: log-only — arbitrary bytes from an open endpoint. A body
    // we cannot parse is the sender's problem, not a defect here.
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  // 1. Honeypot. Answer 200 rather than 400: a bot that learns which shape gets
  // rejected can adapt, and there is no human on the other end to inform.
  if (str(body.company)) {
    return NextResponse.json({ ok: true });
  }

  // 2. Fill time.
  const elapsedMs = typeof body.elapsedMs === 'number' ? body.elapsedMs : 0;
  if (elapsedMs < MIN_FILL_MS) {
    return NextResponse.json({ ok: true });
  }

  const name = str(body.name);
  const email = str(body.email);
  const subject = str(body.subject);
  const message = str(body.message);
  const type = str(body.type) || 'general';

  // Name the first field that failed. The page mirrors these rules as
  // `minLength`/`maxLength` so the browser normally blocks a doomed submit
  // before it costs a round trip — but when the two disagree (a stale bundle,
  // scripting off, a direct POST) an unexplained "Failed to send message" is
  // worse than useless: it invites a retry of input that will fail identically.
  const invalid = firstInvalidField({ name, email, subject, message, type });
  if (invalid) {
    return NextResponse.json({ error: 'invalid_fields', field: invalid }, { status: 400 });
  }

  // 3. Rate limit. A caller we cannot identify is limited under its own key
  // rather than a shared one, so unidentified callers cannot lock each other
  // out; `null` here means only that this one request gets its own bucket.
  const ip = callerIp(request.headers);
  if (ip) {
    const verdict = rateLimit(`contact:${ip}`, RATE_LIMIT.count, RATE_LIMIT.windowMs);
    if (!verdict.allowed) {
      return NextResponse.json(
        { error: 'rate_limited' },
        { status: 429, headers: { 'Retry-After': String(verdict.retryAfterSeconds) } }
      );
    }
  }

  try {
    await EmailService.sendContactMessage({ name, email, subject, message, type });
    return NextResponse.json({ ok: true });
  } catch (error) {
    // `$exception`: the visitor's message did not arrive and they were told it
    // would. Every cause is ours — Resend key, verified domain, template — and
    // nothing else in the product would ever surface it.
    //
    // Fingerprint carries no id or address, so recurrences stack on one issue.
    return serverErrorResponse(error, 'api.contact.send', {
      body: { error: 'send_failed' },
      fingerprint: 'contact:send_failed',
      topic: type,
    });
  }
}
