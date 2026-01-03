import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { vertexSearchService } from '@/services/vertex-search-service';

/**
 * GET /api/workspace/[workspaceId]/vertex/target-sites
 * List all target sites (URL patterns) from GCP Vertex AI Data Store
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

    // Fetch target sites from GCP
    const targetSites = await vertexSearchService.listTargetSites(searchConfig.dataStoreId);

    return NextResponse.json({ targetSites });
  } catch (error) {
    console.error('[API] Error listing target sites:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to list target sites' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/workspace/[workspaceId]/vertex/target-sites
 * Add a new target site (URL pattern) to the datastore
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
    const { uriPattern, type = 'INCLUDE' } = body;

    if (!uriPattern) {
      return NextResponse.json({ error: 'URI pattern is required' }, { status: 400 });
    }

    // Validate type
    if (type !== 'INCLUDE' && type !== 'EXCLUDE') {
      return NextResponse.json({ error: 'Type must be INCLUDE or EXCLUDE' }, { status: 400 });
    }

    // Add target site to GCP
    await vertexSearchService.addTargetSite(searchConfig.dataStoreId, uriPattern, type);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[API] Error adding target site:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to add target site' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/workspace/[workspaceId]/vertex/target-sites
 * Delete a target site (URL pattern) from the datastore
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
    const { uriPattern } = body;

    if (!uriPattern) {
      return NextResponse.json({ error: 'URI pattern is required' }, { status: 400 });
    }

    // Delete target site from GCP
    await vertexSearchService.deleteTargetSite(searchConfig.dataStoreId, uriPattern);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[API] Error deleting target site:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to delete target site' },
      { status: 500 }
    );
  }
}

