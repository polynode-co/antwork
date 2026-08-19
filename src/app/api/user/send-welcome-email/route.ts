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

    // Last, and awaited: Cloud Run stops giving the instance CPU once the
    // response is written, so an un-awaited capture is routinely lost.
    await captureSignUpOnce(authResult.userId, { providerId, surface: 'web' });

    return NextResponse.json({ success: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.send_welcome_email', {
      body: { error: 'Failed to send welcome email' },
    });
  }
}
