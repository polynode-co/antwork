import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { EmailService } from '@/services/email-service';
import crypto from 'crypto';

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

    // Use NEXT_PUBLIC_APP_URL for redirects to ensure consistency
    // Falls back to request origin if env var is not set
    // This ensures redirects use the same domain as the email links
    let origin: string;
    if (process.env.NEXT_PUBLIC_APP_URL) {
      try {
        origin = new URL(process.env.NEXT_PUBLIC_APP_URL).origin;
      } catch {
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

    // Mark token as verified
    await db.collection('dataDeletionVerifications').doc(token).update({
      verified: true,
      verifiedAt: new Date(),
    });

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
    let socialAccountsQuery;
    if (targetUserId) {
      // Find ALL social accounts for this user (all platforms)
      socialAccountsQuery = await db.collection('social_accounts')
        .where('ownerId', '==', targetUserId)
        .get();
    } else {
      // No user found - still create a deletion request for audit purposes
      const confirmationCode = generateConfirmationCode(email);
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
      const confirmationCode = generateConfirmationCode(targetUserId);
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
    const confirmationCode = generateConfirmationCode(targetUserId);

    // Prepare account information for email notification
    const accounts = socialAccountsQuery.docs.map(doc => {
      const accountData = doc.data();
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

    // Send email notification to admin with all account details
    try {
      await EmailService.sendDataDeletionNotification({
        requestorEmail: email,
        userId: targetUserId,
        accounts,
        confirmationCode,
      });
    } catch (emailError) {
      console.error('Failed to send deletion notification email:', emailError);
      // Don't fail the request if email fails - the request is still logged
    }

    // Redirect to status page with confirmation code
    return NextResponse.redirect(
      new URL(`/data-deletion-status?id=${confirmationCode}`, origin)
    );

  } catch (error) {
    console.error('Error verifying data deletion request:', error);
    // Use NEXT_PUBLIC_APP_URL for redirects to ensure consistency
    let origin: string;
    if (process.env.NEXT_PUBLIC_APP_URL) {
      try {
        origin = new URL(process.env.NEXT_PUBLIC_APP_URL).origin;
      } catch {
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
function generateConfirmationCode(identifier: string): string {
  const timestamp = Date.now();
  const random = crypto.randomBytes(8).toString('hex');
  return `user_${identifier}_${timestamp}_${random}`;
}

