import { NextRequest, NextResponse } from 'next/server';
import { reportServerError } from '@/lib/server-error-reporting';
import { getAdminDb } from '@/lib/firebase-admin';
import { sendAdminNotice } from '@/lib/admin-notice';
import { getPlatformDisplayName } from '@/lib/platform-utils';
import { generateDeletionConfirmationCode } from '@/lib/deletion-confirmation-code';
import { readDeletionVerification } from '@/lib/data-deletion-verification';
import { DELETION_GRACE_DAYS, youtubeDeletionStamp } from '@/lib/youtube-data/stamp';

/**
 * Data Deletion Request Verification API
 *
 * GET is the link in the verification email. It changes nothing: mail scanners
 * and link previews open links too. It leads to the page that says what will be
 * deleted and when, whose button sends the POST that creates the request.
 */

export const dynamic = 'force-dynamic';

/** APP_URL's origin, so a redirect stays on the domain of the email's links; the request's own without it. */
function originOf(request: NextRequest): string {
  if (process.env.APP_URL) {
    try {
      return new URL(process.env.APP_URL).origin;
    } catch {
      // error-reporting: log-only — a malformed APP_URL falls back to the
      // request origin, which is correct in every deployed environment.
    }
  }
  return request.nextUrl.origin;
}

/** The line of the admin notice that says what happens by itself, and how to stop it. */
const youtubeNotice = (channels: number) =>
  `YouTube data of ${channels} channel(s) is deleted automatically in ${DELETION_GRACE_DAYS} days. Removing youtubeDataDeleteAfter from the account document stops it.`;

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token');
  const path = token ? `/data-deletion-confirm?token=${encodeURIComponent(token)}` : '/data-deletion-request?error=missing_token';
  return NextResponse.redirect(new URL(path, originOf(request)));
}

export async function POST(request: NextRequest) {
  const origin = originOf(request);
  // 303, so the browser follows with a GET: the default 307 would POST to the page.
  const goTo = (path: string) => NextResponse.redirect(new URL(path, origin), 303);

  try {
    const token = (await request.formData()).get('token');
    const found = await readDeletionVerification(typeof token === 'string' ? token : null);
    if ('problem' in found) return goTo(`/data-deletion-request?error=${found.problem}`);

    const db = getAdminDb();
    const { email, userId: targetUserId } = found;

    // Find ALL social accounts for this user (all platforms)
    const socialAccountsQuery = targetUserId
      ? await db.collection('social_accounts').where('ownerId', '==', targetUserId).get()
      : null;

    // Mark token as verified, and the YouTube channels for deletion in the same
    // write: their data has a time limit, so it does not wait for the review
    // below (`youtube-data/stamp.ts`), and a link that failed can be used again.
    const batch = db.batch();
    batch.update(db.collection('dataDeletionVerifications').doc(found.token), {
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
      // The first notice may predate these channels' marks, and it is where the
      // way to stop them is written.
      if (youtubeChannels > 0) {
        await sendAdminNotice({
          kind: 'data_deletion_requested',
          subject: `🗑️ Data deletion confirmed again - ${email} (${youtubeChannels} YouTube channel(s))`,
          lines: [
            ['Requestor', email],
            ['User ID', targetUserId],
            ['Confirmation code', existingRequest.confirmationCode],
            ['YouTube channels marked', youtubeChannels],
          ],
          body: [
            youtubeNotice(youtubeChannels),
            '',
            'This request was already pending. If it is not processed yet:',
            `node scripts/process-deletion-request.js ${existingRequest.confirmationCode}`,
          ].join('\n'),
        });
      }
      // Redirect to status page - user has verified their email, so it's safe to show
      return goTo(`/data-deletion-status?id=${existingRequest.confirmationCode}`);
    }

    // Now process the actual deletion request
    if (!socialAccountsQuery || !targetUserId) {
      // No user found - still create a deletion request for audit purposes
      const confirmationCode = generateDeletionConfirmationCode(email);
      await db.collection('dataDeletionRequests').doc(confirmationCode).set({
        email,
        confirmationCode,
        requestedAt: new Date(),
        status: 'completed', // No data to delete
        source: 'user-initiated',
        verified: true,
        verificationToken: found.token,
        note: 'User account not found - no data to delete'
      });

      return goTo(`/data-deletion-status?id=${confirmationCode}`);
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
        verificationToken: found.token,
        note: 'No social accounts found - no data to delete'
      });

      return goTo(`/data-deletion-status?id=${confirmationCode}`);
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
      verificationToken: found.token,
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
          ? [youtubeNotice(youtubeChannels), '']
          : []),
        'Action required: the rest is not automatic. Process it by hand:',
        `node scripts/process-deletion-request.js ${confirmationCode}`,
      ].join('\n'),
    });

    // Redirect to status page with confirmation code
    return goTo(`/data-deletion-status?id=${confirmationCode}`);

  } catch (error) {
    // Reported, then the redirect below still runs: this is a GDPR/Meta
    // compliance path, and a failure here means a deletion request the user
    // believes they filed was never recorded.
    await reportServerError(error, 'api.data_deletion.verify');
    return goTo('/data-deletion-request?error=verification_failed');
  }
}
