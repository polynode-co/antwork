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
 * POST /api/workspace/[workspaceId]/datastore/sync-pages
 * 
 * Syncs selected pages with Vertex AI datastore
 * - Adds newly selected pages to the datastore
 * - Removes deselected pages from the datastore
 * - Returns updated status for all pages
 */
export async function POST(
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
    const body = await request.json();
    const { selectedPages } = body as { selectedPages: string[] };

    if (!selectedPages || !Array.isArray(selectedPages)) {
      return NextResponse.json(
        { error: 'selectedPages array is required' },
        { status: 400 }
      );
    }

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
    const member = memberDetails.find((m: { userId: string }) => m.userId === userId);
    const isAdminOrOwner = isOwner || member?.role === 'admin';

    if (!isAdminOrOwner) {
      return NextResponse.json(
        { error: 'Access denied. Only workspace owners and admins can update the datastore.' },
        { status: 403 }
      );
    }

    // Get search config
    const searchConfig = workspaceData?.searchConfig;
    
    if (!searchConfig || !searchConfig.dataStoreId) {
      return NextResponse.json(
        { 
          error: 'Datastore not configured',
          message: 'Please set up the knowledge base first'
        },
        { status: 404 }
      );
    }

    const dataStoreId = searchConfig.dataStoreId;

    // Get current target sites from Vertex AI (not indexed pages - those take 24-48h to index)
    console.log(`[Sync Pages] Fetching target sites for datastore: ${dataStoreId}`);
    
    const targetSites = await vertexSearchService.listTargetSites(dataStoreId);
    
    // Extract URLs from target sites, normalizing format (remove protocol for comparison)
    const targetSiteUrls = new Set(
      targetSites
        .filter(site => site.type === 'INCLUDE')
        .map(site => {
          const url = site.uriPattern;
          // Normalize: add https:// if not present for comparison
          return url.startsWith('http') ? url : `https://${url}`;
        })
    );
    
    const selectedUrls = new Set(selectedPages);

    console.log(`[Sync Pages] Current target sites: ${targetSiteUrls.size}, Selected pages: ${selectedUrls.size}`);

    // Determine pages to add and remove
    const pagesToAdd = selectedPages.filter(url => !targetSiteUrls.has(url));
    const pagesToRemove = Array.from(targetSiteUrls).filter(url => !selectedUrls.has(url));

    console.log(`[Sync Pages] Pages to add: ${pagesToAdd.length}, Pages to remove: ${pagesToRemove.length}`);

    // Add new pages to datastore as target sites
    if (pagesToAdd.length > 0) {
      console.log(`[Sync Pages] Adding ${pagesToAdd.length} pages to datastore as target sites`);
      
      for (const url of pagesToAdd) {
        try {
          await vertexSearchService.addTargetSite(dataStoreId, url, 'INCLUDE');
          console.log(`[Sync Pages] Successfully added target site: ${url}`);
        } catch (error) {
          console.error(`[Sync Pages] Error adding page ${url}:`, error);
        }
      }
    }

    // Remove deselected pages from datastore target sites
    if (pagesToRemove.length > 0) {
      console.log(`[Sync Pages] Removing ${pagesToRemove.length} pages from datastore target sites`);
      
      for (const url of pagesToRemove) {
        try {
          // Normalize URL: remove protocol to match how target sites are stored in Vertex AI
          const normalizedUrl = url.replace(/^https?:\/\//, '');
          await vertexSearchService.deleteTargetSite(dataStoreId, normalizedUrl);
          console.log(`[Sync Pages] Successfully removed target site: ${url}`);
        } catch (error) {
          console.error(`[Sync Pages] Error removing page ${url}:`, error);
          // Continue with other deletions even if one fails
        }
      }
    }

    // Check REAL indexing status from Vertex AI Search datastore
    console.log(`[Sync Pages] Checking real indexing status for ${selectedPages.length} URLs`);
    const indexingStatusResults = await vertexSearchService.checkUrlsIndexingStatus(
      dataStoreId,
      selectedPages
    );

    // Build page statuses based on real indexing data
    const pageStatuses: Record<string, PageStatus> = {};
    const isDomainVerificationPending = searchConfig.status === 'verification_pending';
    
    for (const result of indexingStatusResults) {
      if (result.status === 'indexed') {
        pageStatuses[result.url] = {
          url: result.url,
          status: 'indexed',
          lastUpdated: new Date(),
        };
      } else if (result.status === 'not_in_index') {
        // If domain verification is pending, all non-indexed pages should show as "pending"
        // since they're all waiting for verification to complete before indexing can start
        // Otherwise, check if this was just added - if so, mark as pending
        const wasJustAdded = pagesToAdd.includes(result.url);
        pageStatuses[result.url] = {
          url: result.url,
          status: (isDomainVerificationPending || wasJustAdded) ? 'pending' : 'not_indexed',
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

    // Don't save selectedPages anywhere - Vertex AI target sites are the source of truth
    console.log(`[Sync Pages] Synced ${selectedPages.length} pages with Vertex AI datastore`);

    return NextResponse.json({
      success: true,
      pageStatuses,
      summary: {
        total: selectedPages.length,
        indexed: Object.values(pageStatuses).filter(s => s.status === 'indexed').length,
        pending: Object.values(pageStatuses).filter(s => s.status === 'pending').length,
        indexing: Object.values(pageStatuses).filter(s => s.status === 'indexing').length,
        failed: Object.values(pageStatuses).filter(s => s.status === 'failed').length,
      },
    });

  } catch (error) {
    console.error('[Sync Pages] Error:', error);
    return NextResponse.json(
      { 
        error: 'Failed to sync pages',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

/**
 * GET /api/workspace/[workspaceId]/datastore/sync-pages
 * 
 * Gets the current status of all pages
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
      return NextResponse.json({
        success: true,
        pageStatuses: {},
        summary: {
          total: 0,
          indexed: 0,
          pending: 0,
          indexing: 0,
          failed: 0,
        },
      });
    }

    const dataStoreId = searchConfig.dataStoreId;

    // Get target sites from Vertex AI (source of truth)
    const targetSites = await vertexSearchService.listTargetSites(dataStoreId);
    const targetSiteUrls = targetSites
      .filter(site => site.type === 'INCLUDE')
      .map(site => {
        const url = site.uriPattern;
        return url.startsWith('http') ? url : `https://${url}`;
      });

    if (targetSiteUrls.length === 0) {
      return NextResponse.json({
        success: true,
        pageStatuses: {},
        summary: {
          total: 0,
          indexed: 0,
          pending: 0,
          indexing: 0,
          failed: 0,
        },
      });
    }

    // Check indexing status for target sites
    const indexingStatusResults = await vertexSearchService.checkUrlsIndexingStatus(
      dataStoreId,
      targetSiteUrls
    );

    // Build page statuses based on real indexing data
    const pageStatuses: Record<string, PageStatus> = {};
    const isDomainVerificationPending = searchConfig.status === 'verification_pending';
    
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
          status: isDomainVerificationPending ? 'pending' : 'not_indexed',
          lastUpdated: new Date(),
        };
      } else {
        pageStatuses[result.url] = {
          url: result.url,
          status: 'failed',
          lastUpdated: new Date(),
          error: 'Error checking indexing status',
        };
      }
    }

    return NextResponse.json({
      success: true,
      pageStatuses,
      summary: {
        total: Object.keys(pageStatuses).length,
        indexed: Object.values(pageStatuses).filter((s: unknown) => (s as PageStatus).status === 'indexed').length,
        pending: Object.values(pageStatuses).filter((s: unknown) => (s as PageStatus).status === 'pending').length,
        indexing: Object.values(pageStatuses).filter((s: unknown) => (s as PageStatus).status === 'indexing').length,
        failed: Object.values(pageStatuses).filter((s: unknown) => (s as PageStatus).status === 'failed').length,
      },
    });

  } catch (error) {
    console.error('[Get Page Status] Error:', error);
    return NextResponse.json(
      { 
        error: 'Failed to get page statuses',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

