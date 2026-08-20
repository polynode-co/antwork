import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { EmailService } from '@/services/email-service';
import { captureSignUpOnce } from '@/lib/signup-event';
import { normalizeAuthMethod } from '@/lib/auth-method';

export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { email, displayName, locale, providerId } = await request.json();

    if (!email) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 });
    }

    // BEFORE the emails, and awaited.
    //
    // Awaited because Cloud Run stops giving the instance CPU once the response
    // is written, so an un-awaited capture is routinely lost.
    //
    // First because the sends below can throw — a Resend outage, a rejected
    // address — and this route is the ONLY web emitter of `sign_up`. Behind the
    // emails, one failed send would lose the signup permanently: the caller in
    // `auth-context` fires this once per genuinely new profile and never
    // retries, and the funnel's first step would silently undercount, which is
    // the exact defect this emitter was moved server-side to fix.
    //
    // Safe to run first because `captureSignUpOnce` never throws and latches on
    // the user document, so a retry cannot double-count.
    await captureSignUpOnce(authResult.userId, { providerId, surface: 'web' });

    await EmailService.sendWelcomeEmail({
      email,
      displayName: displayName || 'there',
      locale: locale || 'en',
    });

    // Also send admin notification about new signup
    await EmailService.sendNewUserNotification({
      email,
      displayName: displayName || '',
      userId: authResult.userId,
      // Was hardcoded to 'email', which made every signup notification read
      // `Method: email` regardless of provider.
      signupMethod: normalizeAuthMethod(providerId),
      timestamp: new Date().toISOString(),
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.send_welcome_email', {
      body: { error: 'Failed to send welcome email' },
    });
  }
}
