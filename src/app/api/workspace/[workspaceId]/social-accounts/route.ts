import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { publicSocialAccount } from '@/lib/socials/public-account';
import { ownerHasDiscovery } from '@/lib/billing/analytics-access';
import { instagramCreatorReadsReconnectTarget } from '@/lib/platforms/discovery/instagram-reconnect';

export const dynamic = 'force-dynamic';

/**
 * GET /api/workspace/[workspaceId]/social-accounts
 *
 * The workspace's connected accounts, for any member, without credentials
 * (`publicSocialAccount`). Tokens never reach the browser: a member must not receive the
 * owner's credentials.
 *
 * 200: { accounts: active accounts, pending: accounts waiting on a checkout,
 *        creatorReadsReconnectAccountId?: the Instagram account whose reconnect
 *        onto Unified Login would let this paid workspace read other creators (#2765) }
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    if (!(await isWorkspaceMember(userId, workspaceId))) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    // Equality-only, so Firestore serves both from single-field indexes.
    const accounts = getAdminDb().collection('social_accounts').where('workspaceId', '==', workspaceId);
    const [active, pending] = await Promise.all([
      accounts.where('isActive', '==', true).get(),
      accounts.where('billingState', '==', 'pending_payment').get(),
    ]);

    const activeAccounts = active.docs.map((d) => publicSocialAccount(d.id, d.data()));
    const reconnectTarget = instagramCreatorReadsReconnectTarget(
      activeAccounts,
    );
    // Free owners are refused creator reads by plan first, so the reconnect would unlock nothing.
    const creatorReadsReconnectAccountId =
      reconnectTarget && (await ownerHasDiscovery(await workspaceOwnerId(workspaceId))) ? reconnectTarget : null;

    return NextResponse.json({
      accounts: activeAccounts,
      pending: pending.docs.map((d) => publicSocialAccount(d.id, d.data())),
      ...(creatorReadsReconnectAccountId ? { creatorReadsReconnectAccountId } : {}),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.social_accounts', {
      body: { error: 'Failed to load social accounts.' },
      distinctId: userId,
      workspaceId,
    });
  }
}

async function workspaceOwnerId(workspaceId: string): Promise<string | undefined> {
  const owner = (await getAdminDb().collection('workspaces').doc(workspaceId).get()).get('ownerId');
  return typeof owner === 'string' && owner ? owner : undefined;
}
