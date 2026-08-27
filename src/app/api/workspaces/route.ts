import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';

const adminDb = getAdminDb();

/**
 * POST /api/workspaces
 *
 * Creates a workspace for the authenticated user. No plan caps how many they
 * may have — see `PLAN_LIMITS` in `lib/plan-limits.ts` for why.
 *
 * `provision: true` marks the onboarding call, and makes this idempotent: if
 * the user already owns an active workspace, that one is returned instead of a
 * second being created. This matters because two independent code paths create
 * workspaces — this route, and `agent_service/app/firestore/workspace.py` on
 * the MCP side — and `/workspace/new` decides to call this from the browser's
 * workspace list, which lags the server. Before the cap was removed that race
 * surfaced as a spurious "limit reached" paywall; without the guard it would
 * instead silently hand a brand-new account two workspaces, which is the same
 * bug wearing different clothes.
 *
 * The sidebar's "Create workspace" omits the flag and always gets a new one.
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

    // Normalised here rather than trusted from the client: `website` is read
    // back by the MCP side for drafting context, so a bare hostname and a
    // fully-qualified URL must not become two different stored shapes.
    let website: string | undefined;
    if (typeof body.website === 'string' && body.website.trim()) {
      const raw = body.website.trim();
      const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      try {
        const parsed = new URL(candidate);
        if (parsed.hostname.includes('.') && parsed.hostname.length > 2) {
          website = parsed.toString();
        }
      } catch {
        // error-reporting: log-only — an unparseable website is simply dropped;
        // it is optional, and refusing the whole workspace over it is worse.
      }
    }

    // Onboarding only. Ownership, not membership: being invited into someone
    // else's workspace must not stop this account being given its own.
    if (body.provision === true) {
      const existing = await adminDb
        .collection('workspaces')
        .where('ownerId', '==', userId)
        .where('isActive', '==', true)
        .limit(1)
        .get();

      if (!existing.empty) {
        const doc = existing.docs[0];
        return NextResponse.json({
          workspaceId: doc.id,
          name: doc.get('name') ?? name,
          adopted: true,
        });
      }
    }

    const now = admin.firestore.Timestamp.now();
    const workspaceRef = await adminDb.collection('workspaces').add({
      name,
      ...(website ? { website } : {}),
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
