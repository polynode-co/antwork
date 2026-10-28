import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { roleIn } from '@/lib/workspace-roles';
import { getPostQuotaSnapshot } from '@/lib/quota-helpers';
import { dailyCapOutlook } from '@/lib/posts/daily-cap';
import type { WorkspaceLimits } from '@/lib/limits/limits-view';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * GET /api/workspace/[workspaceId]/limits
 *
 * The signed-in user's post quota and each active account's daily cap, for
 * the composer's validation strip and the Connections list. The same
 * functions MCP (`list_workspaces` `account.quota`, `get_post_context`
 * `dailyPostCap`) and the API (`GET /api/v1/usage`, `GET /api/v1/accounts/{id}`)
 * read, and the ones `commitPost` enforces with, keyed on the same owner: the
 * workspace owner, who pays for every member's posts.
 *
 * `posts.limit` null means the plan has no monthly cap (every plan today).
 * An account maps to null when its platform has no cap.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const workspace = (await adminDb.collection('workspaces').doc(workspaceId).get()).data();
    if (!workspace) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    if (!roleIn(workspace, userId)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const accountsSnap = await adminDb.collection('social_accounts').where('workspaceId', '==', workspaceId).get();
    const accounts = accountsSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as { platform: string; isActive?: boolean }) }))
      .filter((a) => a.isActive !== false);

    const now = Date.now();
    // The owner pays: a member's posts count against the owner's quota
    // (`workspaceBillingOwner`), so a member sees the owner's numbers.
    const ownerId = typeof workspace.ownerId === 'string' && workspace.ownerId ? workspace.ownerId : userId;
    const [quota, caps] = await Promise.all([
      getPostQuotaSnapshot(ownerId),
      Promise.all(
        accounts.map(async (a) => [a.id, await dailyCapOutlook({ id: a.id, platform: a.platform, workspaceId }, ownerId, now)] as const),
      ),
    ]);

    const body: WorkspaceLimits = {
      posts: {
        plan: quota.plan,
        used: quota.used,
        limit: quota.limit,
        remaining: quota.remaining,
        cycleStart: quota.cycle.start.toISOString(),
        cycleEnd: quota.cycle.end.toISOString(),
        ...(quota.indexUnavailable ? { usageUnavailable: true } : {}),
      },
      accounts: Object.fromEntries(caps),
    };
    return NextResponse.json(body);
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.limits', {
      distinctId: userId,
      body: { error: 'Failed to read limits' },
    });
  }
}
