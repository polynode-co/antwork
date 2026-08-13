import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { EmailService } from '@/services/email-service';

export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { email, displayName, locale } = await request.json();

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
      signupMethod: 'email',
      timestamp: new Date().toISOString(),
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.send_welcome_email', {
      body: { error: 'Failed to send welcome email' },
    });
  }
}
