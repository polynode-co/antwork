import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Server-side API route to check if an email is in the allowed users list
 * Uses runtime environment variable ALLOWED_USERS (not NEXT_PUBLIC_*)
 */
export async function POST(request: NextRequest) {
  try {
    const { email } = await request.json();

    if (!email || typeof email !== 'string') {
      return NextResponse.json(
        { error: 'Email is required' },
        { status: 400 }
      );
    }

    const environment = process.env.NEXT_PUBLIC_ENV || process.env.NODE_ENV;

    // In production, allow all users (public app)
    if (environment === 'production' || environment === 'prd') {
      return NextResponse.json({ allowed: true });
    }

    // In dev/stg, check against allowlist
    // Check both NEXT_PUBLIC_ALLOWED_USERS (build-time) and ALLOWED_USERS (runtime)
    const allowedUsersBuildTime = process.env.NEXT_PUBLIC_ALLOWED_USERS || '';
    const allowedUsersRuntime = process.env.ALLOWED_USERS || '';
    
    // Combine both sources, runtime takes precedence
    const allowedUsers = allowedUsersRuntime || allowedUsersBuildTime;
    
    const allowedEmails = allowedUsers
      .split(',')
      .map(e => e.trim().toLowerCase())
      .filter(e => e.length > 0);

    const normalizedEmail = email.toLowerCase().trim();
    const isAllowed = allowedEmails.includes(normalizedEmail);

    return NextResponse.json({ allowed: isAllowed });
  } catch (error) {
    console.error('Error checking allowed user:', error);
    return NextResponse.json(
      { error: 'Failed to check allowed user' },
      { status: 500 }
    );
  }
}
