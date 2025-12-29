import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { vertexSearchService } from '@/services/vertex-search-service';

/**
 * Get Vertex AI Search status for a workspace
 * GET /api/workspace/[workspaceId]/search/status
 */
export async function GET(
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

    // Get the workspace to verify membership
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const workspaceData = workspaceDoc.data();
    
    // Check if user is a member
    const isMember = workspaceData?.ownerId === userId || workspaceData?.members?.includes(userId);

    if (!isMember) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const searchConfig = workspaceData?.searchConfig;

    if (!searchConfig) {
      return NextResponse.json({
        searchConfig: null,
        message: 'Search is not configured for this workspace',
      });
    }

    // If status is verification_pending, check with Vertex AI
    if (searchConfig.status === 'verification_pending') {
      try {
        const verificationStatus = await vertexSearchService.checkVerificationStatus(
          searchConfig.dataStoreId
        );

        // Update status if verified
        if (verificationStatus.verified) {
          const now = Timestamp.now().toDate();
          const updatedConfig = {
            ...searchConfig,
            status: 'active' as const,
            updatedAt: now,
            lastVerificationCheck: now,
          };

          await workspaceRef.update({
            searchConfig: updatedConfig,
            updatedAt: now,
          });

          console.log(`[Search Status] Workspace ${workspaceId} verification completed`);

          return NextResponse.json({
            searchConfig: updatedConfig,
            message: 'Domain verified! Search is now active.',
          });
        } else {
          // Still pending, update last check time
          const now = Timestamp.now().toDate();
          const updatedConfig = {
            ...searchConfig,
            lastVerificationCheck: now,
          };

          await workspaceRef.update({
            'searchConfig.lastVerificationCheck': now,
          });

          return NextResponse.json({
            searchConfig: updatedConfig,
            message: 'Verification pending. Please check your email for verification instructions.',
            needsVerification: verificationStatus.needsVerification,
          });
        }
      } catch (error) {
        console.error('[Search Status] Error checking verification:', error);
        
        // Return current config even if check fails
        return NextResponse.json({
          searchConfig,
          message: 'Unable to check verification status. Please try again later.',
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    // Return current config for other statuses
    return NextResponse.json({
      searchConfig,
    });

  } catch (error) {
    console.error('[Search Status] Error:', error);
    
    return NextResponse.json(
      { error: `Failed to get search status: ${error instanceof Error ? error.message : 'Unknown error'}` },
      { status: 500 }
    );
  }
}

