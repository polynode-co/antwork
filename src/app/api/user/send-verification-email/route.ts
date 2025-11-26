import { NextRequest, NextResponse } from 'next/server';
import { EmailService } from '@/services/email-service';
import { getAdminAuth } from '@/lib/firebase-admin';

export async function POST(request: NextRequest) {
  try {
    // Parse request body
    const body = await request.json();
    const { email, displayName, userId } = body;

    // Validate required fields
    if (!email || !userId) {
      console.error('❌ Missing required fields:', { email, userId });
      return NextResponse.json(
        { error: 'Email and userId are required' },
        { status: 400 }
      );
    }

    // Verify the request is authenticated
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Unauthorized - Bearer token required' },
        { status: 401 }
      );
    }

    const token = authHeader.substring(7);
    try {
      const { auth } = await import('firebase-admin');
      const decodedToken = await auth().verifyIdToken(token);
      
      // Ensure the user is requesting verification for themselves
      if (decodedToken.uid !== userId) {
        return NextResponse.json(
          { error: 'Unauthorized - can only verify your own email' },
          { status: 403 }
        );
      }

      // Check if email is already verified
      const userRecord = await auth().getUser(userId);
      if (userRecord.emailVerified) {
        return NextResponse.json(
          { error: 'Email is already verified' },
          { status: 400 }
        );
      }
    } catch (error) {
      console.error('Token verification failed:', error);
      return NextResponse.json(
        { error: 'Unauthorized - invalid token' },
        { status: 401 }
      );
    }

    // Generate email verification link using Firebase Admin SDK
    const adminAuth = getAdminAuth();
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://antwork.io';
    
    const actionCodeSettings = {
      url: `${appUrl}/login?verified=true`,
      handleCodeInApp: false,
    };

    const verificationLink = await adminAuth.generateEmailVerificationLink(
      email,
      actionCodeSettings
    );

    // Send verification email via Resend
    await EmailService.sendEmailVerification({
      email,
      displayName: displayName || 'there',
      verificationLink,
    });

    return NextResponse.json({ 
      success: true,
      message: 'Verification email sent successfully' 
    });
    
  } catch (error) {
    console.error('Error sending verification email:', error);
    return NextResponse.json(
      { 
        error: 'Failed to send verification email',
        message: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

