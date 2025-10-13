import { NextRequest, NextResponse } from 'next/server';
import { verifyIdToken } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

/**
 * Threads OAuth initiation endpoint
 * Redirects users to Threads authorization page
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get('token');
    
    if (!token) {
      return NextResponse.json(
        { error: 'Authentication token required' },
        { status: 401 }
      );
    }

    const decodedToken = await verifyIdToken(token);
    const userId = decodedToken.uid;

    const threadsClientId = process.env.THREADS_CLIENT_ID;
    const redirectUri = `${process.env.NEXT_PUBLIC_SITE_URL || 'https://antwork.io'}/api/socials/threads/callback`;
    
    if (!threadsClientId) {
      return NextResponse.json(
        { error: 'Threads client ID not configured' },
        { status: 500 }
      );
    }

    // Threads OAuth scopes
    const scopes = [
      'threads_basic',
      'threads_content_publish',
      'threads_manage_insights'
    ].join(',');

    const state = Buffer.from(JSON.stringify({
      userId: userId,
      timestamp: Date.now()
    })).toString('base64');

    const authUrl = new URL('https://www.threads.net/oauth/authorize');
    authUrl.searchParams.set('client_id', threadsClientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('scope', scopes);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('state', state);

    return NextResponse.redirect(authUrl.toString());

  } catch (error) {
    console.error('Threads OAuth initiation error:', error);
    return NextResponse.json(
      { error: 'Failed to initiate Threads authentication' },
      { status: 500 }
    );
  }
}
