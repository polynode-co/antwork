import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { CloudTasksService, BrandExtractionTaskPayload } from '@/services/cloud-tasks-service';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';

const adminDb = getAdminDb();

/**
 * POST /api/workspace/[workspaceId]/schedule-brand-extraction
 *
 * Schedules brand extraction via Cloud Tasks.
 * Called during workspace creation to queue reliable brand extraction.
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
    const body = await request.json();
    const { website, locale } = body;

    if (!website) {
      return NextResponse.json(
        { error: 'website is required' },
        { status: 400 }
      );
    }

    // Verify workspace exists
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 404 }
      );
    }

    // Check if user has access to workspace
    const workspaceData = workspaceDoc.data();
    const isOwner = workspaceData?.ownerId === userId;
    const isMember = workspaceData?.members?.some(
      (m: { userId: string }) => m.userId === userId
    );

    if (!isOwner && !isMember) {
      return NextResponse.json(
        { error: 'Access denied' },
        { status: 403 }
      );
    }

    // Check if extraction is already in progress
    const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
    const brandDnaDoc = await brandDnaRef.get();
    const brandDnaData = brandDnaDoc.data();

    if (brandDnaData?.extractionStatus === 'extracting' || brandDnaData?.extractionStatus === 'queued') {
      return NextResponse.json({
        success: true,
        message: 'Extraction already in progress',
        status: brandDnaData.extractionStatus,
        taskName: brandDnaData.extractionTaskName,
      });
    }

    // Schedule the Cloud Task
    const payload: BrandExtractionTaskPayload = {
      workspaceId,
      userId,
      website,
      locale,
    };

    console.log(`[Schedule Brand Extraction] Scheduling task for workspace ${workspaceId}`);

    const taskName = await CloudTasksService.scheduleBrandExtraction(payload);

    // Update brand_dna with task reference and queued status
    await brandDnaRef.set(
      {
        workspaceId,
        extractionStatus: 'queued',
        extractionAttempt: 0,
        extractionTaskName: taskName,
        updatedAt: Timestamp.now(),
      },
      { merge: true }
    );

    console.log(`[Schedule Brand Extraction] Task scheduled: ${taskName}`);

    return NextResponse.json({
      success: true,
      taskName,
      status: 'queued',
    });

  } catch (error) {
    console.error('[Schedule Brand Extraction] Error:', error);

    // Update brand_dna to failed status if scheduling fails
    try {
      const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
      await brandDnaRef.set(
        {
          workspaceId,
          extractionStatus: 'failed',
          extractionError: error instanceof Error ? error.message : 'Failed to schedule extraction',
          updatedAt: Timestamp.now(),
        },
        { merge: true }
      );
    } catch (updateError) {
      console.error('[Schedule Brand Extraction] Error updating status:', updateError);
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to schedule extraction' },
      { status: 500 }
    );
  }
}
