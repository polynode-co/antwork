import { NextRequest, NextResponse } from 'next/server';
import { reportServerError } from '@/lib/server-error-reporting';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { EmailService } from '@/services/email-service';
import crypto from 'crypto';
import { limitByIp } from '@/lib/ip-rate-limit';

/**
 * Data Deletion Request API
 * 
 * Handles user-initiated data deletion requests.
 * This is used by the "Data deletion instructions URL" page.
 * Works for ALL platforms (Facebook, Instagram, Threads, LinkedIn, X, etc.).
 * 
 * SECURITY: Requires email verification before processing deletion request.
 * Step 1: User submits email → System sends verification email
 * Step 2: User clicks verification link → Deletion request is created
 */

export const dynamic = 'force-dynamic';

/**
 * Requests one IP may make per hour. Each one can send a verification email to
 * any address, so without a cap the route mails strangers on a script's behalf.
 * A person asks once, maybe twice with a typo.
 */
const PER_IP = { count: 3, windowMs: 60 * 60 * 1000 };

export async function POST(request: NextRequest) {
  const limited = limitByIp(request.headers, 'data-deletion-request', PER_IP, {
    body: { error: 'Too many requests. Please try again later.' },
  });
  if (limited) return limited;

  try {
    const { email, userId } = await request.json();

    if (!email) {
      return NextResponse.json(
        { error: 'Email address is required' },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    
    // If userId is provided (user is logged in), verify they match the email
    if (userId) {
      try {
        const userRecord = await getAdminAuth().getUser(userId);
        if (userRecord.email?.toLowerCase() !== email.toLowerCase()) {
          return NextResponse.json(
            { error: 'Email address does not match your account' },
            { status: 403 }
          );
        }
      } catch (authError) {
        // Reported. Nothing to do with email delivery, which is what the
        // previous comment claimed: this is the lookup that checks the signed-in
        // user owns the address they are asking us to erase. Failing it falls
        // through to the email-verification flow, which re-establishes ownership
        // by sending a link — so the request is still safe — but a persistent
        // failure here silently routes every authenticated deletion down the
        // slow path, and the cause is ours.
        await reportServerError(authError, 'api.data_deletion.verify_requester');
      }
    }

    // Check if user exists
    let targetUserId: string | null = null;
    let userDisplayName = 'there';
    
    const usersQuery = await db.collection('users')
      .where('email', '==', email.toLowerCase())
      .limit(1)
      .get();

    if (!usersQuery.empty) {
      targetUserId = usersQuery.docs[0].id;
      const userData = usersQuery.docs[0].data();
      userDisplayName = userData.displayName || userData.email?.split('@')[0] || 'there';
    } else {
      // User not found - still allow verification to proceed
      // This handles cases where users request deletion but account doesn't exist
      userDisplayName = email.split('@')[0] || 'there';
    }

    // SECURITY: Do NOT check for existing requests before email verification
    // This prevents privacy leaks where attackers could discover if someone has a pending request
    // We only check after email verification in the verify endpoint

    // Check if there's an unverified verification token for this email (within expiration)
    const unverifiedVerificationsQuery = await db.collection('dataDeletionVerifications')
      .where('email', '==', email.toLowerCase())
      .where('verified', '==', false)
      .get();

    // Filter out expired tokens
    const validUnverifiedTokens = unverifiedVerificationsQuery.docs.filter(doc => {
      const data = doc.data();
      const expiresAt = data.expiresAt?.toDate();
      return expiresAt && expiresAt > new Date();
    });

    if (validUnverifiedTokens.length > 0) {
      // User already has a pending verification email
      return NextResponse.json({
        success: true,
        message: 'A verification email has already been sent to your email address. Please check your inbox and click the verification link. If you didn\'t receive it, please check your spam folder or wait a few minutes before requesting again.',
        requiresVerification: true,
        alreadySent: true,
      });
    }

    // Generate secure verification token
    const verificationToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 24); // 24 hour expiration

    // Store verification token in Firestore
    await db.collection('dataDeletionVerifications').doc(verificationToken).set({
      email: email.toLowerCase(),
      userId: targetUserId,
      token: verificationToken,
      createdAt: new Date(),
      expiresAt,
      verified: false,
    });

    // Generate verification link
    const appUrl = process.env.APP_URL || 'https://antwork.io';
    const verificationLink = `${appUrl}/api/data-deletion-request/verify?token=${verificationToken}`;

    // Send verification email
    try {
      await EmailService.sendDataDeletionVerification({
        email,
        displayName: userDisplayName,
        verificationLink,
      });
    } catch (emailError) {
      // error-reporting: log-only — email delivery is best-effort here and must
      // not fail the request; the send path itself reports
      console.error('Failed to send verification email:', emailError);
      // Clean up the verification token if email fails
      await db.collection('dataDeletionVerifications').doc(verificationToken).delete();
      return NextResponse.json(
        { error: 'Failed to send verification email. Please try again.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'A verification email has been sent to your email address. Please click the link in the email to confirm your deletion request.',
      requiresVerification: true,
    });

  } catch (error) {
    return serverErrorResponse(error, 'api.data_deletion.request', {
      body: { error: 'Failed to process deletion request' },
    });
  }
}

