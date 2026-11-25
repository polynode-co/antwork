import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { sendAdminNotice } from '@/lib/admin-notice';
import { captureSignUpOnce } from '@/lib/signup-event';
import { recordReferral } from '@/lib/referrals/record-referral';
import { recordPartnerSignup } from '@/lib/partners/attribution';
import { PARTNER_COOKIE } from '@/lib/partners/partner-code';
import { normalizeAuthMethod } from '@/lib/auth-method';
import { describeChannel, describeCountry, describeLanding, sanitizeSignupContext } from '@/lib/signup-acquisition';

/**
 * The web half of "an account came into existence".
 *
 * Named for a welcome email it no longer sends. That email is now a PostHog
 * workflow keyed on the `sign_up` this route emits — see
 * `src/lib/emails/lifecycle/welcome.ts` — because the trigger was the broken
 * part: this route is reached by a fire-and-forget `keepalive` fetch from
 * `auth-context`, which can only ever run for someone who opened the web app.
 * MCP-first accounts never got a welcome at all, while already receiving the
 * "signed up, never connected" nudge keyed on the same event.
 *
 * What is left is the pair that genuinely has to happen server-side: the
 * `sign_up` capture, and the admin notification.
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { email, displayName, locale, providerId, surface, context, lastTouch, anonDistinctId, aiClient } = await request.json();

    if (!email) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 });
    }

    // Awaited because Cloud Run stops giving the instance CPU once the response
    // is written, so an un-awaited capture is routinely lost.
    //
    // First because the notification below can throw — a Resend outage, a
    // rejected address — and this route is the ONLY web emitter of `sign_up`.
    // Behind the send, one failure would lose the signup permanently: the caller
    // in `auth-context` fires this once per genuinely new profile and never
    // retries, and the funnel's first step would silently undercount, which is
    // the exact defect this emitter was moved server-side to fix.
    //
    // Safe to run first because `captureSignUpOnce` never throws and latches on
    // the user document, so a retry cannot double-count.
    //
    // `surface` is client-supplied, so it is clamped to the enum rather than
    // passed through: this property is the denominator of a branch in the
    // welcome email, and a third value would silently take neither side of it.
    // Anything unrecognised falls back to 'web', which is what every account
    // was before the caller started sending this.
    const source = sanitizeSignupContext(context);
    // A partner link (#3401): the click the `aw_partner` cookie recorded in the
    // last 90 days, else this visit's first page. Before `sign_up`, so the
    // event carries `partner`; written once and never over a customer
    // referral, and only for an account created in the last day (never throws).
    const partner = await recordPartnerSignup(authResult.userId, {
      cookie: request.cookies.get(PARTNER_COOKIE)?.value,
      landingUrl: source.landingUrl,
    });
    const claimed = await captureSignUpOnce(authResult.userId, {
      providerId,
      surface: surface === 'mcp' ? 'mcp' : 'web',
      locale,
      anonDistinctId,
      // Stamped on the event as its source (#2728), and recorded on the
      // account with the visit's own touch (#3289).
      source,
      lastTouch: sanitizeSignupContext(lastTouch),
      aiClient,
      partner: partner ?? undefined,
    });

    // The same latch, reused. `onAuthStateChanged` fires several times during an
    // OAuth signup and every open tab runs the caller, and `isBrandNewProfile`
    // comes from Firebase Auth metadata that stays true for the whole first
    // session — so without this, a reload notifies twice. It used to take a
    // second Firestore transaction of its own (`welcomeEmailSentAt`) to say so;
    // the signup claim already knows.
    if (!claimed) {
      return NextResponse.json({ success: true, alreadyHandled: true });
    }

    // A referral link on the first page credits its owner (never throws).
    const referredBy = await recordReferral(authResult.userId, source.landingUrl);

    // The heads-up to Iker, through PostHog (`admin-notice.ts`). Prd only, as
    // it was: workflows exist only there.
    const acquisition = acquisitionLines(source);
    await sendAdminNotice({
      kind: 'new_user',
      subject: `🎉 New user signup - ${displayName || email}`,
      lines: [
        ['Name', displayName],
        ['Email', email],
        ['User ID', authResult.userId],
        // Was hardcoded to 'email', which made every signup notification read
        // `Method: email` regardless of provider.
        ['Method', normalizeAuthMethod(providerId)],
        ['AI client', typeof aiClient === 'string' ? aiClient.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60) || undefined : undefined],
        ['Channel', acquisition.channel],
        ['First page', acquisition.landingPage],
        ['Country', acquisition.country],
        ['Referred by', referredBy ?? undefined],
        ['Partner', partner ?? undefined],
      ],
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.send_welcome_email', {
      body: { error: 'Failed to record signup' },
    });
  }
}

function acquisitionLines(ctx: ReturnType<typeof sanitizeSignupContext>) {
  return {
    channel: describeChannel(ctx),
    landingPage: describeLanding(ctx) ?? 'Not captured',
    country: describeCountry(ctx),
  };
}
