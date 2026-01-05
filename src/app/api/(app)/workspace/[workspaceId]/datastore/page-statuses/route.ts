import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, getAdminDb } from '@/lib/firebase-admin';
import { vertexSearchService } from '@/services/vertex-search-service';

const adminDb = getAdminDb();

export interface PageStatus {
  url: string;
  status: 'indexed' | 'pending' | 'indexing' | 'failed' | 'not_indexed';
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
            pending: 0,
            indexing: 0,
            failed: 0,
            not_indexed: 0,
          }
        },
        { status: 200 }
      );
    }

    // Get Brand DNA to retrieve selected pages
    const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
    const brandDnaDoc = await brandDnaRef.get();

    if (!brandDnaDoc.exists) {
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

    const brandDna = brandDnaDoc.data();
    const selectedPages = brandDna?.brandIdentity?.selectedPages || [];

    if (selectedPages.length === 0) {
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

    const dataStoreId = searchConfig.dataStoreId;

    // Check REAL indexing status from Vertex AI Search datastore
    console.log(`[Page Statuses] Checking real indexing status for ${selectedPages.length} URLs`);
    const indexingStatusResults = await vertexSearchService.checkUrlsIndexingStatus(
      dataStoreId,
      selectedPages
    );

    // Build page statuses based on real indexing data
    const pageStatuses: Record<string, PageStatus> = {};
    for (const result of indexingStatusResults) {
      if (result.status === 'indexed') {
        pageStatuses[result.url] = {
          url: result.url,
          status: 'indexed',
          lastUpdated: new Date(),
        };
      } else if (result.status === 'not_in_index') {
        pageStatuses[result.url] = {
          url: result.url,
          status: 'not_indexed',
          lastUpdated: new Date(),
        };
      } else {
        // Error status
        pageStatuses[result.url] = {
          url: result.url,
          status: 'failed',
          lastUpdated: new Date(),
          error: 'Error checking indexing status',
        };
      }
    }

    // Calculate summary
    const summary = {
      total: Object.keys(pageStatuses).length,
      indexed: Object.values(pageStatuses).filter(s => s.status === 'indexed').length,
      pending: Object.values(pageStatuses).filter(s => s.status === 'pending').length,
      indexing: Object.values(pageStatuses).filter(s => s.status === 'indexing').length,
      failed: Object.values(pageStatuses).filter(s => s.status === 'failed').length,
      not_indexed: Object.values(pageStatuses).filter(s => s.status === 'not_indexed').length,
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


