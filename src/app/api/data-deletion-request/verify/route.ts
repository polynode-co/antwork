import { NextRequest, NextResponse } from 'next/server';
import { reportServerError } from '@/lib/server-error-reporting';
import { getAdminDb } from '@/lib/firebase-admin';
import { sendAdminNotice } from '@/lib/admin-notice';
import { getPlatformDisplayName } from '@/lib/platform-utils';
import { generateDeletionConfirmationCode } from '@/lib/deletion-confirmation-code';
import { youtubeDeletionStamp } from '@/lib/youtube-data/stamp';

/**
 * Data Deletion Request Verification API
 * 
 * Verifies the email verification token and creates the actual deletion request.
 * This endpoint is called when the user clicks the verification link in their email.
 */

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const token = searchParams.get('token');

    // Use APP_URL for redirects to ensure consistency
    // Falls back to request origin if env var is not set
    // This ensures redirects use the same domain as the email links
    let origin: string;
    if (process.env.APP_URL) {
      try {
        origin = new URL(process.env.APP_URL).origin;
      } catch {
        // error-reporting: log-only — a URL that will not parse is handled by the
        // fallback below
        // If URL parsing fails, use request origin
        origin = request.nextUrl.origin;
      }
    } else {
      origin = request.nextUrl.origin;
    }

    if (!token) {
      return NextResponse.redirect(
        new URL('/data-deletion-request?error=missing_token', origin)
      );
    }

    const db = getAdminDb();

    // Find verification token
    const verificationDoc = await db.collection('dataDeletionVerifications')
      .doc(token)
      .get();

    if (!verificationDoc.exists) {
      return NextResponse.redirect(
        new URL('/data-deletion-request?error=invalid_token', origin)
      );
    }

    const verificationData = verificationDoc.data()!;

    // Check if already verified
    if (verificationData.verified) {
      return NextResponse.redirect(
        new URL('/data-deletion-request?error=already_verified', origin)
      );
    }

    // Check expiration
    const expiresAt = verificationData.expiresAt?.toDate();
    if (expiresAt && expiresAt < new Date()) {
      // Clean up expired token
      await db.collection('dataDeletionVerifications').doc(token).delete();
      return NextResponse.redirect(
        new URL('/data-deletion-request?error=token_expired', origin)
      );
    }

    const email = verificationData.email;
    const targetUserId = verificationData.userId;

    // Find ALL social accounts for this user (all platforms)
    const socialAccountsQuery = targetUserId
      ? await db.collection('social_accounts').where('ownerId', '==', targetUserId).get()
      : null;

    // Mark token as verified, and the YouTube channels for deletion in the same
    // write: their data has a time limit, so it does not wait for the review
    // below (`youtube-data/stamp.ts`), and a link that failed can be used again.
    const batch = db.batch();
    batch.update(db.collection('dataDeletionVerifications').doc(token), {
      verified: true,
      verifiedAt: new Date(),
    });
    let youtubeChannels = 0;
    for (const doc of socialAccountsQuery?.docs ?? []) {
      const stamp = youtubeDeletionStamp(doc.data(), 'deletion_request');
      if (Object.keys(stamp).length === 0) continue;
      batch.update(doc.ref, stamp);
      youtubeChannels += 1;
    }
    await batch.commit();

    // SECURITY: Check for existing pending request AFTER email verification
    // This ensures only the email owner can discover their pending requests
    const existingPendingRequest = await db.collection('dataDeletionRequests')
      .where('email', '==', email.toLowerCase())
      .where('status', '==', 'pending')
      .orderBy('requestedAt', 'desc')
      .limit(1)
      .get();

    if (!existingPendingRequest.empty) {
      const existingRequest = existingPendingRequest.docs[0].data();
      // Redirect to status page - user has verified their email, so it's safe to show
      return NextResponse.redirect(
        new URL(`/data-deletion-status?id=${existingRequest.confirmationCode}`, origin)
      );
    }

    // Now process the actual deletion request
    if (!socialAccountsQuery) {
      // No user found - still create a deletion request for audit purposes
      const confirmationCode = generateDeletionConfirmationCode(email);
      await db.collection('dataDeletionRequests').doc(confirmationCode).set({
        email,
        confirmationCode,
        requestedAt: new Date(),
        status: 'completed', // No data to delete
        source: 'user-initiated',
        verified: true,
        verificationToken: token,
        note: 'User account not found - no data to delete'
      });

      return NextResponse.redirect(
        new URL(`/data-deletion-status?id=${confirmationCode}`, origin)
      );
    }

    if (socialAccountsQuery.empty) {
      // No accounts found - still create a deletion request for audit
      const confirmationCode = generateDeletionConfirmationCode(targetUserId);
      await db.collection('dataDeletionRequests').doc(confirmationCode).set({
        userId: targetUserId,
        email,
        confirmationCode,
        requestedAt: new Date(),
        status: 'pending', // Pending admin review
        source: 'user-initiated',
        verified: true,
        verificationToken: token,
        note: 'No social accounts found - no data to delete'
      });

      return NextResponse.redirect(
        new URL(`/data-deletion-status?id=${confirmationCode}`, origin)
      );
    }

    // Generate confirmation code
    const confirmationCode = generateDeletionConfirmationCode(targetUserId);

    // Prepare account information for email notification
    const accounts = socialAccountsQuery.docs.map(doc => {
      const accountData = doc.data();
      // The request and the notice outlive the deletion, so a YouTube channel
      // is named in them by Antwork's own id, never by YouTube's.
      if (accountData.platform === 'youtube') {
        return { platform: 'youtube', accountName: 'YouTube', accountHandle: doc.id, appScopedUserId: undefined, accountId: doc.id };
      }
      return {
        platform: accountData.platform,
        accountName: accountData.accountName || 'Unknown',
        accountHandle: accountData.accountHandle || 'Unknown',
        appScopedUserId: accountData.appScopedUserId || undefined,
        accountId: accountData.accountId || doc.id,
      };
    });

    // Create deletion request record (status: pending - requires admin review)
    await db.collection('dataDeletionRequests').doc(confirmationCode).set({
      userId: targetUserId,
      email,
      confirmationCode,
      requestedAt: new Date(),
      status: 'pending', // Pending admin review - NOT automatic
      source: 'user-initiated',
      verified: true,
      verificationToken: token,
      platforms: accounts.map(a => a.platform),
      accountsCount: accounts.length,
      accounts: accounts.map(a => ({
        platform: a.platform,
        accountId: a.accountId,
        appScopedUserId: a.appScopedUserId,
      })),
    });

    // The heads-up to Iker, through PostHog (`admin-notice.ts`). Never throws,
    // so it cannot fail the request; the request itself is already stored.
    await sendAdminNotice({
      kind: 'data_deletion_requested',
      subject: `🗑️ Data deletion request - ${email} (${accounts.length} account(s))`,
      lines: [
        ['Requestor', email],
        ['User ID', targetUserId],
        ['Confirmation code', confirmationCode],
        ['Accounts to delete', accounts.length],
      ],
      body: [
        ...accounts.map(
          (a) =>
            `${getPlatformDisplayName(a.platform)}: ${a.accountName} (@${a.accountHandle}), id ${a.accountId}` +
            (a.appScopedUserId ? `, app-scoped ${a.appScopedUserId}` : '')
        ),
        '',
        ...(youtubeChannels > 0
          ? [
              `YouTube data of ${youtubeChannels} channel(s) is deleted automatically in 3 days. Removing youtubeDataDeleteAfter from the account document stops it.`,
              '',
            ]
          : []),
        'Action required: the rest is not automatic. Process it by hand:',
        `node scripts/process-deletion-request.js ${confirmationCode}`,
      ].join('\n'),
    });

    // Redirect to status page with confirmation code
    return NextResponse.redirect(
      new URL(`/data-deletion-status?id=${confirmationCode}`, origin)
    );

  } catch (error) {
    // Reported, then the redirect below still runs: this is a GDPR/Meta
    // compliance path, and a failure here means a deletion request the user
    // believes they filed was never recorded.
    await reportServerError(error, 'api.data_deletion.verify');
    // Use APP_URL for redirects to ensure consistency
    let origin: string;
    if (process.env.APP_URL) {
      try {
        origin = new URL(process.env.APP_URL).origin;
      } catch {
        // error-reporting: log-only — a malformed APP_URL falls back to the
        // request origin, which is correct in every deployed environment.
        origin = request.nextUrl.origin;
      }
    } else {
      origin = request.nextUrl.origin;
    }
    return NextResponse.redirect(
      new URL('/data-deletion-request?error=verification_failed', origin)
    );
  }
}

/**
 * Generate a unique confirmation code
 */

