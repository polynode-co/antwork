import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { checkWorkspaceLimit, WorkspaceLimitReachedError } from '@/lib/quota-helpers';

const adminDb = getAdminDb();

/**
 * POST /api/workspaces
 *
 * Creates a workspace for the authenticated user, subject to the plan's
 * workspace limit.
 *
 * This exists because the limit cannot be enforced anywhere else. The browser
 * used to create workspaces directly through the client SDK, and Firestore rules
 * cannot count documents, so there was no point at which "one workspace on free"
 * could be checked. `DatabaseService.createWorkspace` even carried a comment
 * claiming the check happened "server-side in the create workspace form/API" —
 * it did not, and `SubscriptionService.canCreateWorkspace` returned a hardcoded
 * `true`.
 *
 * Deliberately not gated on an active subscription: this runs during onboarding,
 * before `activate-free-plan`, so requiring one would deadlock a new account.
 */
export async function POST(request: NextRequest) {
  const auth = await verifyAuthOrRespond(request);
  if (auth instanceof NextResponse) return auth;
  const userId = auth.userId;

  try {
    // error-reporting: log-only — an unparseable body is answered by the
    // required-name check below, which is the same 400 either way.
    const body = await request.json().catch(() => ({}));
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : null;
    if (!name) {
      return NextResponse.json({ error: 'A workspace name is required' }, { status: 400 });
    }

    try {
      await checkWorkspaceLimit(userId);
    } catch (error) {
      if (error instanceof WorkspaceLimitReachedError) {
        // error-reporting: log-only — a plan limit refusal, answered with a 429 —
        // a product outcome, not a defect
        return NextResponse.json(
          {
            error: `Your ${error.plan} plan includes ${error.limit} workspace${error.limit === 1 ? '' : 's'}. Upgrade to create another.`,
            code: 'workspace_limit_reached',
            used: error.used,
            limit: error.limit,
          },
          { status: 429 }
        );
      }
      throw error;
    }

    const now = admin.firestore.Timestamp.now();
    const workspaceRef = await adminDb.collection('workspaces').add({
      name,
      ownerId: userId,
      members: [userId],
      isActive: true,
      // Monotonic counter bumped by updateWorkspace; surfaced in MCP responses
      // so host-memory caches invalidate on brand edits.
      brandVersion: 1,
      memberDetails: [{ userId, role: 'owner', addedAt: now, addedBy: userId }],
      createdAt: now,
      updatedAt: now,
      settings: {
        allowMemberInvites: true,
        socialMediaConnections: { x: false, linkedin: false, facebook: false, threads: false },
        ...(typeof body.settings === 'object' && body.settings !== null ? body.settings : {}),
      },
    });

    return NextResponse.json({ workspaceId: workspaceRef.id, name });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspaces.create', {
      distinctId: userId,
      body: { error: 'Failed to create workspace' },
    });
  }
}
