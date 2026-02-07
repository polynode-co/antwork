import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { initializeWorkspaceSetup } from '@/lib/workspace-setup';
import { getAdminDb } from '@/lib/firebase-admin';

/**
 * POST /api/workspace/[workspaceId]/setup
 *
 * Unified endpoint to initialize workspace setup tasks:
 * - Brand extraction via Cloud Tasks
 * - Datastore creation via Cloud Tasks
 *
 * Called by:
 * - Workspace creation flow (from workspace-setup-service.ts)
 * - Stripe webhook (checkout.session.completed for onboarding)
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const { workspaceId } = await params;

  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { userId } = authResult;

    // Check if workspace is soft-deleted
    const adminDb = getAdminDb();
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists || workspaceDoc.data()?.isActive === false) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    // Get optional locale and skipDatastore from request body
    const body = await request.json().catch(() => ({}));
    const locale = body.locale;
    const skipDatastore = body.skipDatastore === true;

    // Run the unified setup logic
    const result = await initializeWorkspaceSetup({
      workspaceId,
      userId,
      locale,
      skipDatastore,
    });

    return NextResponse.json(result);

  } catch (error) {
    console.error('[Workspace Setup API] Error:', error);

    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to initialize workspace setup' },
      { status: 500 }
    );
  }
}
