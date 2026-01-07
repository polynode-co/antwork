import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { vertexSearchService } from '@/services/vertex-search-service';

/**
 * GET /api/workspace/[workspaceId]/vertex/sitemaps
 * List all sitemaps from GCP Vertex AI Data Store
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params;
    const authHeader = request.headers.get('authorization');

    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const token = authHeader.substring(7);
    let decodedToken;
    try {
      decodedToken = await adminAuth.verifyIdToken(token);
    } catch {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = decodedToken.uid;

    // Verify workspace access
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const workspaceData = workspaceDoc.data();

    // Check if user has access to this workspace
    const isOwner = workspaceData?.ownerId === userId;
    if (!isOwner) {
      const memberDetails = workspaceData?.memberDetails || [];
      const isMember = memberDetails.some((m: { userId: string }) => m.userId === userId);
      if (!isMember) {
        return NextResponse.json({ error: 'Access denied' }, { status: 403 });
      }
    }

    // Get datastore ID from workspace
    const searchConfig = workspaceData?.searchConfig;
    if (!searchConfig?.dataStoreId) {
      return NextResponse.json({ error: 'No datastore configured' }, { status: 404 });
    }

    // Try to fetch sitemaps from GCP first
    let sitemaps;
    try {
      sitemaps = await vertexSearchService.listSitemaps(searchConfig.dataStoreId);
    } catch (error) {
      console.error('[API] Error fetching sitemaps from GCP, using Firestore backup:', error);
      // Fall back to Firestore tracking (without status - only basic info)
      sitemaps = (searchConfig.sitemaps || []).map((uri: string) => ({ 
        uri,
        // Status will be undefined when falling back to Firestore
        siteVerificationState: undefined,
        indexingStatus: undefined,
        updateTime: undefined,
      }));
    }

    // If GCP returned nothing but we have Firestore tracking, use that
    if (sitemaps.length === 0 && searchConfig.sitemaps && searchConfig.sitemaps.length > 0) {
      console.log('[API] GCP returned no sitemaps, using Firestore backup');
      sitemaps = searchConfig.sitemaps.map((uri: string) => ({ 
        uri,
        // Status will be undefined when falling back to Firestore
        siteVerificationState: undefined,
        indexingStatus: undefined,
        updateTime: undefined,
      }));
    }

    return NextResponse.json({ sitemaps });
  } catch (error) {
    console.error('[API] Error listing sitemaps:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to list sitemaps' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/workspace/[workspaceId]/vertex/sitemaps
 * Add a new sitemap to the datastore
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params;
    const authHeader = request.headers.get('authorization');

    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const token = authHeader.substring(7);
    let decodedToken;
    try {
      decodedToken = await adminAuth.verifyIdToken(token);
    } catch {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = decodedToken.uid;

    // Verify workspace access
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const workspaceData = workspaceDoc.data();

    // Check if user has access to this workspace
    const isOwner = workspaceData?.ownerId === userId;
    if (!isOwner) {
      const memberDetails = workspaceData?.memberDetails || [];
      const isMember = memberDetails.some((m: { userId: string }) => m.userId === userId);
      if (!isMember) {
        return NextResponse.json({ error: 'Access denied' }, { status: 403 });
      }
    }

    // Get datastore ID from workspace
    const searchConfig = workspaceData?.searchConfig;
    if (!searchConfig?.dataStoreId) {
      return NextResponse.json({ error: 'No datastore configured' }, { status: 404 });
    }

    // Parse request body
    const body = await request.json();
    const { uri } = body;

    if (!uri) {
      return NextResponse.json({ error: 'Sitemap URI is required' }, { status: 400 });
    }

    // Validate sitemap URL
    if (!uri.includes('sitemap') && !uri.endsWith('.xml')) {
      return NextResponse.json(
        { error: 'Invalid sitemap URL. Must contain "sitemap" or end with ".xml"' },
        { status: 400 }
      );
    }

    // Add sitemap to GCP
    await vertexSearchService.addSitemap(searchConfig.dataStoreId, uri);

    // Also track in Firestore for reliable listing
    const currentSitemaps = searchConfig.sitemaps || [];
    if (!currentSitemaps.includes(uri)) {
      await workspaceRef.update({
        'searchConfig.sitemaps': [...currentSitemaps, uri],
        'searchConfig.updatedAt': new Date(),
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[API] Error adding sitemap:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to add sitemap' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/workspace/[workspaceId]/vertex/sitemaps
 * Delete a sitemap from the datastore
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params;
    const authHeader = request.headers.get('authorization');

    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const token = authHeader.substring(7);
    let decodedToken;
    try {
      decodedToken = await adminAuth.verifyIdToken(token);
    } catch {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = decodedToken.uid;

    // Verify workspace access
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const workspaceData = workspaceDoc.data();

    // Check if user has access to this workspace
    const isOwner = workspaceData?.ownerId === userId;
    if (!isOwner) {
      const memberDetails = workspaceData?.memberDetails || [];
      const isMember = memberDetails.some((m: { userId: string }) => m.userId === userId);
      if (!isMember) {
        return NextResponse.json({ error: 'Access denied' }, { status: 403 });
      }
    }

    // Get datastore ID from workspace
    const searchConfig = workspaceData?.searchConfig;
    if (!searchConfig?.dataStoreId) {
      return NextResponse.json({ error: 'No datastore configured' }, { status: 404 });
    }

    // Parse request body
    const body = await request.json();
    const { uri } = body;

    if (!uri) {
      return NextResponse.json({ error: 'Sitemap URI is required' }, { status: 400 });
    }

    // Delete sitemap from GCP
    await vertexSearchService.deleteSitemap(searchConfig.dataStoreId, uri);

    // Also remove from Firestore tracking
    const currentSitemaps = searchConfig.sitemaps || [];
    await workspaceRef.update({
      'searchConfig.sitemaps': currentSitemaps.filter((s: string) => s !== uri),
      'searchConfig.updatedAt': new Date(),
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[API] Error deleting sitemap:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to delete sitemap' },
      { status: 500 }
    );
  }
}

