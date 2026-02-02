import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { initializeWorkspaceSetup } from '@/lib/workspace-setup';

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

    // Get optional locale from request body
    const body = await request.json().catch(() => ({}));
    const locale = body.locale;

    // Run the unified setup logic
    const result = await initializeWorkspaceSetup({
      workspaceId,
      userId,
      locale,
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
