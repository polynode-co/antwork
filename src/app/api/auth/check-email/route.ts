import { NextRequest, NextResponse } from 'next/server';

// Get allowed emails from environment variable (comma-separated)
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

