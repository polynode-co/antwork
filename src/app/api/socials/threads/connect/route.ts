import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { THREADS_COMMENTS_SCOPES, metaCommentsRequestedFor } from '@/lib/socials/meta-comments-scopes';

export const dynamic = 'force-dynamic';

/**
 * Threads OAuth initiation endpoint
 * Redirects users to Threads authorization page
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const auth = await resolveConnectPrincipal(searchParams);
    if (!auth.ok) {
      return connectAuthFailureResponse(auth, request.nextUrl);
    }
    const { userId, workspaceId, surface, clientLinkId } = auth.principal;
    const onboarding = searchParams.get('onboarding') === 'true';
    const reauthenticate = searchParams.get('reauthenticate') === 'true';
    const reauthAccountId = reauthenticate ? searchParams.get('accountId') || null : null;

    // Check account limit during onboarding (5 accounts max)
    if (onboarding) {
      try {
        const adminDb = getAdminDb();
        const activeAccountsSnapshot = await adminDb
          .collection('social_accounts')
          .where('workspaceId', '==', workspaceId)
          .where('isActive', '==', true)
          .get();

        if (activeAccountsSnapshot.size >= 5) {
          const redirectUrl = `${process.env.APP_URL}/home?error=account_limit_reached`;
          return NextResponse.redirect(redirectUrl);
        }
      } catch (error) {
        // error-reporting: log-only — an advisory pre-check that fails open; the
        // limit is enforced again at the point of connection
        console.error('Error checking account limit:', error);
        // Continue with OAuth flow if check fails (fail open)
      }
    }

    const threadsClientId = process.env.THREADS_CLIENT_ID;
    const redirectUri = `${process.env.APP_URL}/api/socials/threads/callback`;
    
    if (!threadsClientId) {
      return NextResponse.json(
        { error: 'Threads client ID not configured' },
        { status: 500 }
      );
    }

    // Threads OAuth scopes. The reply scopes are asked only of the
    // listed accounts (meta-comments-scopes.ts).
    const scopes = [
      'threads_basic',
      'threads_content_publish',
      'threads_manage_insights',
      ...(metaCommentsRequestedFor(userId) ? THREADS_COMMENTS_SCOPES : []),
    ].join(',');

    const state = signConnectState({
      clientLinkId,
      userId: userId,
      workspaceId: workspaceId,
      timestamp: Date.now(),
      onboarding,
      reauthAccountId,
    });
    if (!state) {
      return NextResponse.json({ error: 'Server not configured' }, { status: 500 });
    }

    const authUrl = new URL('https://www.threads.net/oauth/authorize');
    authUrl.searchParams.set('client_id', threadsClientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('scope', scopes);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('state', state);
    // No `auth_type=reauthenticate` — see instagram/connect for the reasoning.
    // It forced a password re-entry on every attempt.

    // Intent, recorded before we hand off to threads. Without this the
    // consent-screen drop-off is invisible: a user who never clicked and a
    // user who clicked and bailed both produce no event at all.
    await captureSocialConnectStarted({
      userId,
      workspaceId,
      platform: 'threads',
      isReconnect: reauthenticate,
      surface,
    });

    return markConnectOrigin(NextResponse.redirect(authUrl.toString()), connectOriginFor(surface, searchParams));

  } catch (error) {
    return serverErrorResponse(error, 'api.socials.threads.connect', {
      body: { error: 'Failed to initiate Threads authentication' },
    });
  }
}

