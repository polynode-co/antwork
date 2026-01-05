import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, getAdminDb } from '@/lib/firebase-admin';
import { vertexSearchService } from '@/services/vertex-search-service';

const adminDb = getAdminDb();

export interface PageStatus {
  url: string;
  status: 'indexed' | 'not_in_index' | 'error';
  lastUpdated?: Date;
  error?: string;
}

/**
 * GET /api/workspace/[workspaceId]/datastore/page-statuses
 * 
 * Gets the REAL indexing status of pages from Vertex AI Search datastore
 * This checks the actual indexed documents, not just target sites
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
    const memberDetails = workspaceData?.memberDetails || [];
    const isMember = memberDetails.some((m: { userId: string }) => m.userId === userId);

    if (!isOwner && !isMember) {
      return NextResponse.json(
        { error: 'Access denied' },
        { status: 403 }
      );
    }

    // Get search config
    const searchConfig = workspaceData?.searchConfig;
    
    if (!searchConfig || !searchConfig.dataStoreId) {
      return NextResponse.json(
        { 
          error: 'Datastore not configured',
          pageStatuses: {},
          summary: {
            total: 0,
            indexed: 0,
            not_indexed: 0,
            error: 0,
          }
        },
        { status: 200 }
      );
    }

    // Get url_maps to retrieve selected pages
    const urlMapsRef = adminDb.collection('url_maps').doc(workspaceId);
    const urlMapsDoc = await urlMapsRef.get();

    if (!urlMapsDoc.exists) {
      return NextResponse.json({
        success: true,
        pageStatuses: {},
        summary: {
          total: 0,
          indexed: 0,
          pending: 0,
          indexing: 0,
          failed: 0,
          not_indexed: 0,
        },
      });
    }

    const urlMaps = urlMapsDoc.data();
    const selectedPages = urlMaps?.selectedPages || [];

    if (selectedPages.length === 0) {
      return NextResponse.json({
        success: true,
        pageStatuses: {},
        summary: {
          total: 0,
          indexed: 0,
          not_indexed: 0,
          error: 0,
        },
      });
    }

    const dataStoreId = searchConfig.dataStoreId;

    // Check REAL indexing status from Vertex AI Search datastore
    console.log(`[Page Statuses] Checking real indexing status for ${selectedPages.length} URLs`);
    const indexingStatusResults = await vertexSearchService.checkUrlsIndexingStatus(
      dataStoreId,
      selectedPages
    );

    // Build page statuses based on real indexing data from Vertex AI
    const pageStatuses: Record<string, PageStatus> = {};
    
    for (const result of indexingStatusResults) {
      pageStatuses[result.url] = {
        url: result.url,
        status: result.status, // Use raw Vertex AI status: 'indexed', 'not_in_index', or 'error'
        lastUpdated: new Date(),
        error: result.status === 'error' ? 'Error checking indexing status' : undefined,
      };
    }

    // Calculate summary
    const summary = {
      total: Object.keys(pageStatuses).length,
      indexed: Object.values(pageStatuses).filter(s => s.status === 'indexed').length,
      not_indexed: Object.values(pageStatuses).filter(s => s.status === 'not_in_index').length,
      error: Object.values(pageStatuses).filter(s => s.status === 'error').length,
    };

    console.log(`[Page Statuses] Summary:`, summary);

    return NextResponse.json({
      success: true,
      pageStatuses,
      summary,
    });

  } catch (error) {
    console.error('[Page Statuses] Error:', error);
    return NextResponse.json(
      { 
        error: 'Failed to get page statuses',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}


