import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { vertexSearchService } from '@/services/vertex-search-service';

/**
 * GET /api/workspace/[workspaceId]/indexed-pages
 * 
 * Returns the list of pages currently indexed in Vertex AI Search for this workspace
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    // Verify authentication
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const token = authHeader.substring(7);
    let decodedToken;
    try {
      decodedToken = await adminAuth.verifyIdToken(token);
    } catch {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }
    const userId = decodedToken.uid;

    const { workspaceId } = params;

    // Verify workspace access
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 404 }
      );
    }

    const workspaceData = workspaceDoc.data();

    // Check if user has access to this workspace
    const isOwner = workspaceData?.ownerId === userId;
    
    if (!isOwner) {
      // Check if user is a member (members are stored in memberDetails array within workspace doc)
      const memberDetails = workspaceData?.memberDetails || [];
      const isMember = memberDetails.some((m: { userId: string }) => m.userId === userId);

      if (!isMember) {
        return NextResponse.json(
          { error: 'Access denied' },
          { status: 403 }
        );
      }
    }

    // Fetch datastore ID dynamically from workspace searchConfig
    const searchConfig = workspaceData?.searchConfig;
    
    if (!searchConfig || !searchConfig.dataStoreId) {
      return NextResponse.json(
        { 
          error: 'Search not configured',
          message: 'Please configure Website Index in Brand DNA settings first'
        },
        { status: 404 }
      );
    }

    const dataStoreId = searchConfig.dataStoreId;

    // Get indexed pages from Vertex AI Search
    const { pages, nextPageToken } = await vertexSearchService.listIndexedPages(
      dataStoreId,
      {
        pageSize: 100, // Get up to 100 pages
      }
    );

    return NextResponse.json({
      success: true,
      pages,
      nextPageToken,
      dataStoreId,
    });

  } catch (error) {
    console.error('[Indexed Pages] Error:', error);
    return NextResponse.json(
      { 
        error: 'Failed to fetch indexed pages',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}
