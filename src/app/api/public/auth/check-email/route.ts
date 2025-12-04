import { NextRequest, NextResponse } from 'next/server';

/**
 * @deprecated This API endpoint is deprecated.
 * Email domain validation is now performed client-side during sign in/up.
 * This endpoint is kept for backward compatibility but should not be used.
 * 
 * The new authentication flow validates @polynode.co domain at sign in/up time
 * in the auth-context.tsx file, eliminating the need for per-page API calls.
 */
const getAllowedEmails = (): string[] => {
  const emails = process.env.ALLOWED_EMAILS || '';
  const emailList = emails
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(email => email.length > 0);
  
  return emailList;
};

export async function POST(request: NextRequest) {
  try {
    const { email } = await request.json();
    
    if (!email) {
      return NextResponse.json(
        { allowed: false, error: 'Email is required' },
        { status: 400 }
      );
    }

    const allowedEmails = getAllowedEmails();
    const normalizedEmail = email.toLowerCase().trim();
    
    // If no whitelist is configured, deny access (fail closed for security)
    if (allowedEmails.length === 0) {
      console.error('❌ ALLOWED_EMAILS not configured or empty - denying access for security');
      return NextResponse.json({ 
        allowed: false,
        message: 'Email whitelist is not configured. Access denied.'
      });
    }

    const isAllowed = allowedEmails.includes(normalizedEmail);

    return NextResponse.json({ 
      allowed: isAllowed,
      message: isAllowed 
        ? 'Email is authorized' 
        : 'This email is not authorized for beta access'
    });
  } catch (error) {
    console.error('Error checking email:', error);
    return NextResponse.json(
      { allowed: false, error: 'Failed to validate email' },
      { status: 500 }
    );
  }
}

