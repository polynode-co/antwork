import { NextRequest, NextResponse } from 'next/server';
import { EmailService } from '@/services/email-service';
import { initializeAdmin } from '@/lib/firebase-admin';

export async function POST(request: NextRequest) {
  try {
    // Parse request body
    const body = await request.json();
    const { email, displayName, userId, signupMethod } = body;

    // Validate required fields
    if (!email || !userId) {
      console.error('❌ Missing required fields:', { email, userId });
      return NextResponse.json(
        { error: 'Email and userId are required' },
        { status: 400 }
      );
    }

    // Verify the request is authenticated (optional but recommended)
    const authHeader = request.headers.get('authorization');
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      try {
        initializeAdmin();
        const { auth } = await import('firebase-admin');
        const decodedToken = await auth().verifyIdToken(token);
        
        // Ensure the user is sending the email for themselves
        if (decodedToken.uid !== userId) {
          return NextResponse.json(
            { error: 'Unauthorized' },
            { status: 403 }
          );
        }
      } catch (error) {
        console.error('Token verification failed:', error);
        // Continue anyway for new user signup scenario
      }
    }

    // Send welcome email to user
    await EmailService.sendWelcomeEmail({
      email,
      displayName: displayName || 'there',
    });

    // Send admin notification (production only)
    await EmailService.sendNewUserNotification({
      email,
      displayName: displayName || 'Unknown',
      userId,
      signupMethod: signupMethod || 'Unknown',
      timestamp: new Date().toISOString(),
    });

    return NextResponse.json({ 
      success: true,
      message: 'Welcome email sent successfully' 
    });
    
  } catch (error) {
    console.error('Error sending welcome email:', error);
    return NextResponse.json(
      { error: 'Failed to send welcome email' },
      { status: 500 }
    );
  }
}

