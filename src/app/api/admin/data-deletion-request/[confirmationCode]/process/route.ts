import { NextRequest, NextResponse } from 'next/server';
import { accountPostCacheRefs } from '@/lib/platforms/account-post-caches';
import { reportServerError } from '@/lib/server-error-reporting';
import { getAdminDb } from '@/lib/firebase-admin';
import { EmailService } from '@/services/email-service';
import { Timestamp } from 'firebase-admin/firestore';
import crypto from 'crypto';
import { eraseYouTubeChannels } from '@/lib/youtube-data/sweep';

/**
 * Admin API Endpoint to Process Data Deletion Requests
 * 
 * This endpoint allows admins to process pending deletion requests.
 * It:
 * 1. Deletes the stored YouTube data, then all social accounts for the user
 * 2. Deletes all OAuth sessions for the user (contains access tokens, refresh tokens, etc.)
 * 3. Updates deletion request status to 'completed'
 * 4. Sends confirmation email to user
 * 
 * SECURITY: Protected with ADMIN_API_TOKEN
 */

export const dynamic = 'force-dynamic';

/**
 * Verify admin authentication
 * Always requires ADMIN_API_TOKEN regardless of environment
 */
function verifyAdminAuth(request: NextRequest): boolean {
  const adminToken = process.env.ADMIN_API_TOKEN;
  
  // Always require admin token to be configured
  if (!adminToken) {
    console.error('⚠️ ADMIN_API_TOKEN not configured! Endpoint is disabled.');
    return false;
  }

  // Check for token in headers (x-admin-token or Authorization Bearer)
  const headerToken = request.headers.get('x-admin-token');
  const authHeader = request.headers.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
  
  const providedToken = headerToken || bearerToken;
  
  if (!providedToken) {
    return false;
  }

  // Use constant-time comparison to prevent timing attacks
  if (providedToken.length !== adminToken.length) {
    return false;
  }
  return crypto.timingSafeEqual(
    Buffer.from(providedToken),
    Buffer.from(adminToken)
  );
}

export async function POST(
  request: NextRequest,
  props: { params: Promise<{ confirmationCode: string }> }
) {
  const params = await props.params;
  // Verify admin authentication
  if (!verifyAdminAuth(request)) {
    const adminToken = process.env.ADMIN_API_TOKEN;
    if (!adminToken) {
      return NextResponse.json(
        { 
          error: 'Unauthorized - Admin API token not configured',
          message: 'ADMIN_API_TOKEN environment variable must be set'
        },
        { status: 401 }
      );
    }
    return NextResponse.json(
      { 
        error: 'Unauthorized - Invalid or missing admin token',
        message: 'Include x-admin-token header or Authorization Bearer token'
      },
      { status: 401 }
    );
  }

  try {
    const { confirmationCode } = params;

    if (!confirmationCode) {
      return NextResponse.json(
        { error: 'Confirmation code is required' },
        { status: 400 }
      );
    }

    const db = getAdminDb();

    // Get the deletion request
    const deletionRequestDoc = await db.collection('dataDeletionRequests')
      .doc(confirmationCode)
      .get();

    if (!deletionRequestDoc.exists) {
      return NextResponse.json(
        { error: 'Deletion request not found' },
        { status: 404 }
      );
    }

    const deletionRequest = deletionRequestDoc.data()!;

    // Meta's callback deletes by itself and stores no Antwork user. Processing
    // one here would delete nothing and mark it completed.
    if (deletionRequest.source === 'meta-callback') {
      return NextResponse.json(
        { error: 'This request came from Meta and names no Antwork user; it cannot be processed here.' },
        { status: 400 }
      );
    }

    // Check if already processed
    if (deletionRequest.status === 'completed') {
      return NextResponse.json(
        { error: 'Deletion request has already been processed' },
        { status: 400 }
      );
    }

    if (deletionRequest.status === 'failed') {
      return NextResponse.json(
        { error: 'Deletion request previously failed. Please review before retrying.' },
        { status: 400 }
      );
    }

    const userId = deletionRequest.userId;
    const email = deletionRequest.email;

    // Delete all social accounts for this user
    let deletedCount = 0;
    const deletedPlatforms: string[] = [];
    let deletedOAuthSessions = 0;

    if (userId) {
      // Find ALL social accounts for this user (all platforms)
      const socialAccountsQuery = await db.collection('social_accounts')
        .where('ownerId', '==', userId)
        .get();

      // YouTube data outlives the account documents deleted below, and is found
      // through them, so it goes first. On a failure nothing else is deleted
      // and the request stays pending, to be processed again.
      const failedChannels = await eraseYouTubeChannels(socialAccountsQuery.docs, 'deletion_request');
      if (failedChannels > 0) {
        return NextResponse.json(
          { error: 'YouTube data could not be fully deleted. The request is still pending: process it again.' },
          { status: 500 }
        );
      }

      if (!socialAccountsQuery.empty) {
        // Delete all social accounts
        const batch = db.batch();
        socialAccountsQuery.docs.forEach(doc => {
          const accountData = doc.data();
          deletedPlatforms.push(accountData.platform || 'unknown');
          batch.delete(doc.ref);
          for (const ref of accountPostCacheRefs<FirebaseFirestore.DocumentReference>(db, doc.id)) {
            batch.delete(ref);
          }
          deletedCount++;
        });
        await batch.commit();
      }

      // Delete all OAuth sessions for this user (contains access tokens, refresh tokens, etc.)
      const oauthSessionsQuery = await db.collection('oauth_sessions')
        .where('userId', '==', userId)
        .get();

      if (!oauthSessionsQuery.empty) {
        const oauthBatch = db.batch();
        oauthSessionsQuery.docs.forEach(doc => {
          oauthBatch.delete(doc.ref);
          deletedOAuthSessions++;
        });
        await oauthBatch.commit();
      }
    }

    // Update deletion request status to completed
    await db.collection('dataDeletionRequests').doc(confirmationCode).update({
      status: 'completed',
      completedAt: Timestamp.now(),
      deletedAccountsCount: deletedCount,
      deletedPlatforms: Array.from(new Set(deletedPlatforms)), // Unique platforms
      deletedOAuthSessionsCount: deletedOAuthSessions,
    });

    // Send confirmation email to user
    try {
      // Get user display name if available
      let displayName = 'there';
      if (userId) {
        const userDoc = await db.collection('users').doc(userId).get();
        if (userDoc.exists) {
          const userData = userDoc.data();
          displayName = userData?.displayName || userData?.email?.split('@')[0] || 'there';
        }
      } else {
        displayName = email.split('@')[0] || 'there';
      }

      const appUrl = process.env.APP_URL || 'https://antwork.io';
      const statusUrl = `${appUrl}/data-deletion-status?id=${confirmationCode}`;

      await EmailService.sendDataDeletionConfirmation({
        email,
        displayName,
        confirmationCode,
        deletedAccountsCount: deletedCount,
        deletedPlatforms: Array.from(new Set(deletedPlatforms)),
        statusUrl,
      });
    } catch (emailError) {
      // error-reporting: log-only — email delivery is best-effort here and must
      // not fail the request; the send path itself reports
      console.error('Failed to send deletion confirmation email:', emailError);
      // Don't fail the request if email fails - deletion is already complete
    }

    // Build response message
    let message = `Successfully processed deletion request. Deleted ${deletedCount} social account(s).`;
    if (deletedOAuthSessions > 0) {
      message += ` Also deleted ${deletedOAuthSessions} OAuth session(s).`;
    }

    return NextResponse.json({
      success: true,
      message,
      deletedAccountsCount: deletedCount,
      deletedPlatforms: Array.from(new Set(deletedPlatforms)),
      deletedOAuthSessionsCount: deletedOAuthSessions,
    });

  } catch (error) {
    // Reported: a deletion the user was told would happen did not.
    await reportServerError(error, 'api.admin.process_data_deletion');
    
    // Try to mark as failed
    try {
      const db = getAdminDb();
      const { confirmationCode } = params;
      await db.collection('dataDeletionRequests').doc(confirmationCode).update({
        status: 'failed',
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    } catch (updateError) {
      // error-reporting: log-only — a best-effort status write inside the
      // handler for a failure that was already reported above.
      console.error('Failed to update deletion request status:', updateError);
    }

    return NextResponse.json(
      { error: 'Failed to process deletion request' },
      { status: 500 }
    );
  }
}

