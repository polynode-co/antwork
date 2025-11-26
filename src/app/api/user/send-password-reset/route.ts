import { NextRequest, NextResponse } from 'next/server';
import { EmailService } from '@/services/email-service';
import { getAdminAuth } from '@/lib/firebase-admin';

export async function POST(request: NextRequest) {
  try {
    // Parse request body
    const body = await request.json();
    const { email, displayName } = body;

    // Validate required fields
    if (!email) {
      console.error('❌ Missing required field: email');
      return NextResponse.json(
        { error: 'Email is required' },
        { status: 400 }
      );
    }

    // Generate password reset link using Firebase Admin SDK
    const adminAuth = getAdminAuth();
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://antwork.io';
    
    const actionCodeSettings = {
      url: `${appUrl}/reset-password`,
      handleCodeInApp: false,
    };

    // Check if user exists before generating reset link
    // This prevents email enumeration attacks
    let userRecord;
    try {
      userRecord = await adminAuth.getUserByEmail(email);
    } catch (error: unknown) {
      // If user doesn't exist, still return success to prevent email enumeration
      // But don't actually send the email
      if (error && typeof error === 'object' && 'code' in error && error.code === 'auth/user-not-found') {
        console.log('⚠️ Password reset requested for non-existent email (preventing enumeration):', email);
        // Return success to prevent email enumeration attacks
        return NextResponse.json({ 
          success: true,
          message: 'If an account exists with this email, a password reset link has been sent.' 
        });
      }
      throw error;
    }

    // Generate password reset link
    const resetLink = await adminAuth.generatePasswordResetLink(
      email,
      actionCodeSettings
    );

    // Send password reset email via Resend
    await EmailService.sendPasswordReset({
      email,
      displayName: displayName || userRecord.displayName || 'there',
      resetLink,
    });

    return NextResponse.json({ 
      success: true,
      message: 'Password reset email sent successfully' 
    });
    
  } catch (error) {
    console.error('Error sending password reset email:', error);
    return NextResponse.json(
      { 
        error: 'Failed to send password reset email',
        message: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

