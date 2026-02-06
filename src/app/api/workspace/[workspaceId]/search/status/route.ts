import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { vertexSearchService } from '@/services/vertex-search-service';
import type { SearchConfig } from '@/types/database';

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
    if (workspaceData?.isActive === false) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    // Check if user is a member
    const isMember = workspaceData?.ownerId === userId || workspaceData?.members?.includes(userId);

    if (!isMember) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const originalSearchConfig = workspaceData?.searchConfig as SearchConfig | undefined;

    if (!originalSearchConfig) {
      return NextResponse.json({
        searchConfig: null,
        message: 'Search is not configured for this workspace',
      });
    }

    // Helper function to serialize dates properly for JSON response
    const serializeSearchConfig = (config: SearchConfig | { createdAt?: Date | { toDate?: () => Date } | Timestamp; updatedAt?: Date | { toDate?: () => Date } | Timestamp; lastVerificationCheck?: Date | { toDate?: () => Date } | Timestamp }) => {
      const serializeDate = (date?: Date | { toDate?: () => Date } | Timestamp): string | undefined => {
        if (!date) return undefined;
        if (date instanceof Date) return date.toISOString();
        if (date instanceof Timestamp) return date.toDate().toISOString();
        if (typeof date === 'object' && 'toDate' in date && typeof date.toDate === 'function') {
          return date.toDate().toISOString();
        }
        return undefined;
      };

      const { createdAt, updatedAt, lastVerificationCheck, ...rest } = config;
      const serialized = {
        ...rest,
        createdAt: serializeDate(createdAt),
        updatedAt: serializeDate(updatedAt),
        lastVerificationCheck: serializeDate(lastVerificationCheck),
      } as Omit<SearchConfig, 'createdAt' | 'updatedAt' | 'lastVerificationCheck'> & {
        createdAt?: string;
        updatedAt?: string;
        lastVerificationCheck?: string;
      };
      return serialized;
    };

    // If status is verification_pending, indexing, or active, check with Vertex AI for latest status
    if (originalSearchConfig.status === 'verification_pending' || originalSearchConfig.status === 'indexing' || originalSearchConfig.status === 'active') {
      try {
        const verificationStatus = await vertexSearchService.checkVerificationStatus(
          originalSearchConfig.dataStoreId
        );

        // Update status if verified and pages are indexed
        if (verificationStatus.verified && !verificationStatus.isIndexing) {
          const now = Timestamp.now();
          const updatedConfig: SearchConfig = {
            ...originalSearchConfig,
            status: 'active' as const,
            updatedAt: now.toDate(),
            lastVerificationCheck: now.toDate(),
          };

          // Build update object, only including defined fields
          const updateData: Record<string, string | Timestamp> = {
            'searchConfig.status': 'active',
            'searchConfig.updatedAt': now,
            'searchConfig.lastVerificationCheck': now,
            updatedAt: now,
          };

          await workspaceRef.update(updateData);

          console.log(`[Search Status] Workspace ${workspaceId} is fully indexed and active`);

          return NextResponse.json({
            searchConfig: serializeSearchConfig(updatedConfig),
            message: 'Your website is indexed and ready for AI-powered content.',
            indexedPagesCount: verificationStatus.indexedPagesCount || 0,
          });
        } else if (verificationStatus.verified && verificationStatus.isIndexing) {
          // Domain verified but pages still indexing
          const now = Timestamp.now();
          const updatedConfig: SearchConfig = {
            ...originalSearchConfig,
            status: 'indexing' as const,
            updatedAt: now.toDate(),
            lastVerificationCheck: now.toDate(),
          };

          // Build update object, only including defined fields
          const updateData: Record<string, string | Timestamp> = {
            'searchConfig.status': 'indexing',
            'searchConfig.updatedAt': now,
            'searchConfig.lastVerificationCheck': now,
            updatedAt: now,
          };

          await workspaceRef.update(updateData);

          console.log(`[Search Status] Workspace ${workspaceId} domain verified, pages indexing`);

          return NextResponse.json({
            searchConfig: serializeSearchConfig(updatedConfig),
            message: 'Domain verified. Pages are being indexed. This usually takes 1-2 days.',
            isIndexing: true,
            indexedPagesCount: verificationStatus.indexedPagesCount || 0,
          });
        } else {
          // Still pending verification
          const now = Timestamp.now();

          await workspaceRef.update({
            'searchConfig.lastVerificationCheck': now,
          });

          const updatedConfig: SearchConfig = {
            ...originalSearchConfig,
            lastVerificationCheck: now.toDate(),
          };

          return NextResponse.json({
            searchConfig: serializeSearchConfig(updatedConfig),
            message: 'Verification pending. Please check your email for verification instructions.',
            needsVerification: verificationStatus.needsVerification,
            indexedPagesCount: 0,
          });
        }
      } catch (error) {
        console.error('[Search Status] Error checking verification:', error);
        
        // Return current config even if check fails
        return NextResponse.json({
          searchConfig: serializeSearchConfig(originalSearchConfig),
          message: 'Unable to check verification status. Please try again later.',
          error: error instanceof Error ? error.message : 'Unknown error',
          indexedPagesCount: 0,
        });
      }
    }

    // Return current config for other statuses
    return NextResponse.json({
      searchConfig: serializeSearchConfig(originalSearchConfig),
      indexedPagesCount: 0,
    });

  } catch (error) {
    console.error('[Search Status] Error:', error);
    
    return NextResponse.json(
      { error: `Failed to get search status: ${error instanceof Error ? error.message : 'Unknown error'}` },
      { status: 500 }
    );
  }
}

