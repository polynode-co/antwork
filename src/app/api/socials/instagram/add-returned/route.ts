import { NextRequest, NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { clientActor } from '@/lib/client-links/actor';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { takeReturnedInstagramAccounts } from '@/lib/socials/instagram-returned-accounts';
import { isSameInstagramAccount } from '@/lib/socials/instagram-unified-login';
import { captureSocialConnected, captureSocialConnectFailed } from '@/lib/social-connect-analytics';
import { accountLimitErrorCode, checkSocialAccountLimit, isAccountPaymentRequired } from '@/lib/quota-helpers';
import { provisionPaidAccount } from '@/lib/socials/provision-over-allowance';
import { newAccountBillingFields } from '@/lib/socials/account-billing';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import { workspaceBillingOwner } from '@/lib/workspace-access';
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { reportServerError } from '@/lib/server-error-reporting';

/**
 * "Add @B" on the wrong-account notice (#158): a reconnect of one Instagram
 * account came back as another that is not connected here, and the person
 * chose to add it. The callback kept the account and its token
 * (`instagram-returned-accounts.ts`); this writes it as a new account, within
 * the plan's allowance like any connect, and lands on Connections the way a
 * callback does. A navigation, not a fetch, so a connect past the allowance
 * goes to the paywall exactly as from a callback.
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const auth = await resolveConnectPrincipal(searchParams);
  if (!auth.ok) {
    return connectAuthFailureResponse(auth, request.nextUrl);
  }
  const { userId: principalId, workspaceId, clientLinkId } = auth.principal;
  const actorId = clientLinkId ? clientActor(clientLinkId) : principalId;
  const connectionsUrl = `${process.env.APP_URL}/workspace/${workspaceId}/connections`;

  try {
    const adminDb = getAdminDb();
    const session = await takeReturnedInstagramAccounts(adminDb, searchParams.get('session'), { workspaceId, actorId });
    if (!session) {
      return NextResponse.redirect(`${connectionsUrl}?error=instagram_add_expired`);
    }
    const { accounts, loginType } = session;
    const userId = await workspaceBillingOwner(workspaceId, actorId);

    const hereSnap = await adminDb
      .collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('platform', '==', 'instagram')
      .get();
    const isHere = (username: string, id: unknown) =>
      hereSnap.docs.some((d) =>
        isSameInstagramAccount(
          { accountId: d.get('accountId'), accountHandle: d.get('accountHandle'), accountName: d.get('accountName') },
          { id: String(id ?? ''), username },
        ),
      );

    let wrote = 0;
    for (const account of accounts) {
      // Connected meanwhile (a second press, another tab): nothing to add.
      if (isHere(account.username, account.fields.accountId)) continue;

      const storedProfileImageUrl = await storeSocialProfileImage(
        account.profilePictureUrl ?? undefined,
        workspaceId,
        'instagram',
        String(account.fields.accountId ?? ''),
      );
      const accountFields: Record<string, unknown> = {
        ...account.fields,
        workspaceId,
        isActive: true,
        lastSyncAt: Timestamp.now(),
        ...(storedProfileImageUrl ? { profileImageUrl: storedProfileImageUrl } : {}),
      };

      try {
        await checkSocialAccountLimit(userId, 1, 'instagram', actorId);
      } catch (limitError) {
        // error-reporting: log-only — billed or refused, each a product
        // outcome with its own event, not a defect
        if (isAccountPaymentRequired(limitError)) {
          return provisionPaidAccount({ userId, workspaceId, platform: 'instagram', loginType, accountFields });
        }
        await captureSocialConnectFailed({ userId, workspaceId, platform: 'instagram', reason: 'account_limit_reached', loginType });
        return NextResponse.redirect(`${connectionsUrl}?error=${accountLimitErrorCode(limitError)}`);
      }
      await adminDb.collection('social_accounts').add({
        ...accountFields,
        ownerId: userId,
        connectedBy: actorId,
        platform: 'instagram',
        connectedAt: Timestamp.now(),
        ...newAccountBillingFields(),
      });
      wrote++;
    }

    if (wrote > 0) {
      await adminDb.collection('workspaces').doc(workspaceId).update({
        'settings.socialMediaConnections.instagram': true,
        connectionsModifiedAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
      await captureSocialConnected({
        userId,
        workspaceId,
        platform: 'instagram',
        loginType,
        isReconnect: false,
        via: 'account_select',
        accountCount: wrote,
      });
      await nameWorkspaceAfterAccount(workspaceId);
    }
    return NextResponse.redirect(`${connectionsUrl}?success=instagram_connected`);
  } catch (error) {
    await reportServerError(error, 'api.socials.instagram.add_returned', { distinctId: principalId });
    return NextResponse.redirect(`${connectionsUrl}?error=connection_failed`);
  }
}
