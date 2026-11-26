import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { pickerConnectedIds } from '@/lib/socials/picker-connected-ids';
import { pickerRoom } from '@/lib/socials/picker-room';
import { pickerAccountsForBrowser } from '@/lib/socials/picker-accounts';
import { getAdminDb } from '@/lib/firebase-admin';
import { pickerActorOrRespond } from '@/lib/client-links/picker-auth';
import { canUsePlatformById } from '@/lib/platforms/gated-server';

const adminDb = getAdminDb();

// Server-side response cache to prevent repeated fetches
// This survives across requests but is cleared on server restart
const responseCache = new Map<string, { data: unknown; timestamp: number }>();
const CACHE_TTL_MS = 60 * 1000; // Cache for 60 seconds

export async function GET(request: NextRequest) {
  // No subscription check (not verifyAuthAndSubscription)
  // because users connect social accounts during onboarding BEFORE they have a subscription
  // A signed-in member, or a client answering from their client link.
  const authResult = await pickerActorOrRespond(request);
  if (authResult instanceof NextResponse) {
    return authResult;
  }
  const authenticatedUserId = authResult;
  // Gated (`platforms/gated.ts`): only an allowlisted tester answers this picker.
  if (!(await canUsePlatformById('google_business', authenticatedUserId))) {
    return NextResponse.json({ error: 'Not available', code: 'platform_unavailable' }, { status: 403 });
  }

  const searchParams = request.nextUrl.searchParams;
  const sessionId = searchParams.get('sessionId');

  if (!sessionId) {
    return NextResponse.json(
      { error: 'Missing sessionId' },
      { status: 400 }
    );
  }

  // Check cache first
  const cached = responseCache.get(sessionId);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return NextResponse.json(cached.data);
  }

  try {
    const sessionDoc = await adminDb.collection('oauth_sessions').doc(sessionId).get();

    if (!sessionDoc.exists) {
      return NextResponse.json(
        { error: 'Session not found or expired' },
        { status: 404 }
      );
    }

    const sessionData = sessionDoc.data();

    // Verify platform matches
    if (sessionData?.platform !== 'google_business') {
      return NextResponse.json(
        { error: 'Invalid session platform' },
        { status: 400 }
      );
    }

    // Verify the authenticated user owns this session
    if ((sessionData?.actorId ?? sessionData?.userId) !== authenticatedUserId) {
      return NextResponse.json(
        { error: 'Unauthorized - session does not belong to authenticated user' },
        { status: 403 }
      );
    }
    
    // Validate required session data
    if (!sessionData?.workspaceId || !sessionData?.userId) {
      console.error('Missing workspaceId or userId in session:', {
        sessionId,
        hasWorkspaceId: !!sessionData?.workspaceId,
        hasUserId: !!sessionData?.userId,
      });
      return NextResponse.json(
        { error: 'Invalid session data: missing workspaceId or userId' },
        { status: 400 }
      );
    }
    
    // Check if session has expired
    if (sessionData?.expiresAtTimestamp) {
      const expiresAt = sessionData.expiresAtTimestamp.toDate();
      if (expiresAt < new Date()) {
        // Clean up expired session
        await adminDb.collection('oauth_sessions').doc(sessionId).delete();
        return NextResponse.json(
          { error: 'Session expired. Please try connecting again.' },
          { status: 410 }
        );
      }
    }

    // Get already connected accounts
    // Only query if workspaceId and userId are present
    let connectedAccountIds: string[] = [];
    try {
      const connectedAccountsQuery = await adminDb
        .collection('social_accounts')
        .where('workspaceId', '==', sessionData.workspaceId)
        .where('ownerId', '==', sessionData.userId)
        .where('platform', '==', 'google_business')
        .where('isActive', '==', true)
        .get();

      // Leaves the account being reconnected pickable; see the helper.
      connectedAccountIds = pickerConnectedIds(connectedAccountsQuery.docs, sessionData?.reauthAccountId);
    } catch (queryError) {
      // error-reporting: log-only — the picker still lists accounts; it just
      // cannot grey out the already-connected ones
      console.error('Error querying connected accounts:', queryError);
      // Continue with empty array - this is not a fatal error
      // The user can still select accounts even if we can't check existing ones
    }

    const responseData = {
      accounts: pickerAccountsForBrowser(sessionData?.accounts),
      connectedAccountIds,
      onboarding: sessionData?.onboarding || false,
      // The plan's room, so the picker ticks only what fits (#3452).
      ...(await pickerRoom({
        userId: sessionData.userId,
        workspaceId: sessionData.workspaceId,
        platform: 'google_business',
        accounts: sessionData.accounts,
      })),
    };
    
    // Cache the successful response
    responseCache.set(sessionId, { data: responseData, timestamp: Date.now() });
    
    return NextResponse.json(responseData);
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.google_business.accounts', {
      body: { error: 'Failed to fetch account data' },
    });
  }
}

