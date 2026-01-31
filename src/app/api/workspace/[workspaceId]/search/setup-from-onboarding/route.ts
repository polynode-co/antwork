import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import type { SearchConfig } from '@/types/database';

// Helper function to serialize dates properly
const serializeSearchConfig = (config: SearchConfig | { createdAt?: Date | { toDate?: () => Date }; updatedAt?: Date | { toDate?: () => Date }; lastVerificationCheck?: Date | { toDate?: () => Date } }) => {
  const serializeDate = (date?: Date | { toDate?: () => Date }): string | undefined => {
    if (!date) return undefined;
    if (date instanceof Date) return date.toISOString();
    if (typeof date === 'object' && 'toDate' in date && typeof date.toDate === 'function') {
      return date.toDate().toISOString();
    }
    return undefined;
  };

  return {
    ...config,
    createdAt: serializeDate(config.createdAt),
    updatedAt: serializeDate(config.updatedAt),
    lastVerificationCheck: serializeDate(config.lastVerificationCheck),
  };
};

/**
 * Schedule Vertex AI Search datastore creation for a workspace
 * POST /api/workspace/[workspaceId]/search/setup-from-onboarding
 *
 * This endpoint validates the user and schedules a Cloud Task to create the datastore.
 * The actual datastore creation is handled by /api/tasks/workspace/[workspaceId]/create-datastore
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params;
    const authHeader = request.headers.get('authorization');
    const token = authHeader?.replace('Bearer ', '');

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Verify the user's token
    const decodedToken = await adminAuth.verifyIdToken(token);
    const userId = decodedToken.uid;

    // Get the workspace to verify ownership
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const workspaceData = workspaceDoc.data();

    // Check if user is owner or admin
    const isOwner = workspaceData?.ownerId === userId;
    const memberDetails = workspaceData?.memberDetails || [];
    const userMember = memberDetails.find((m: { userId: string; role: string }) => m.userId === userId);
    const isAdmin = userMember?.role === 'admin';

    if (!isOwner && !isAdmin) {
      return NextResponse.json(
        { error: 'Only workspace owners and admins can setup search' },
        { status: 403 }
      );
    }

    // Check if search is already configured or in progress
    if (workspaceData?.searchConfig?.dataStoreId) {
      return NextResponse.json({
        success: true,
        message: 'Search already configured',
        searchConfig: serializeSearchConfig(workspaceData.searchConfig),
      });
    }

    // Check if creation is already in progress
    if (workspaceData?.searchConfig?.status === 'creating') {
      return NextResponse.json({
        success: true,
        message: 'Datastore creation already in progress',
        status: 'creating',
      });
    }

    // Get brand DNA to retrieve website
    const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
    const brandDnaDoc = await brandDnaRef.get();

    if (!brandDnaDoc.exists) {
      return NextResponse.json(
        { error: 'Brand DNA not found. Please complete onboarding first.' },
        { status: 404 }
      );
    }

    const brandDna = brandDnaDoc.data();
    const website = brandDna?.brandIdentity?.website;

    if (!website) {
      return NextResponse.json(
        { error: 'Website not found in brand DNA' },
        { status: 400 }
      );
    }

    console.log(`[Setup From Onboarding] Scheduling datastore creation for workspace ${workspaceId}`);

    // Schedule the datastore creation via Cloud Tasks
    const taskName = await CloudTasksService.scheduleDatastoreCreation({
      workspaceId,
      userId,
      website,
    });

    // Update workspace to show creation is scheduled
    await workspaceRef.update({
      'searchConfig.status': 'creating',
      'searchConfig.taskName': taskName,
      updatedAt: new Date(),
    });

    console.log(`[Setup From Onboarding] Datastore creation task scheduled: ${taskName}`);

    return NextResponse.json({
      success: true,
      message: 'Datastore creation scheduled',
      taskName,
      status: 'creating',
    });

  } catch (error) {
    console.error('[Setup From Onboarding] Error:', error);

    const errorMessage = error instanceof Error ? error.message : 'Unknown error';

    return NextResponse.json(
      { error: `Failed to schedule datastore creation: ${errorMessage}` },
      { status: 500 }
    );
  }
}



