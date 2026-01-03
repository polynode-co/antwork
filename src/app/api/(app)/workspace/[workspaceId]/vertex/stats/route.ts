import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { vertexSearchService } from '@/services/vertex-search-service';

export async function GET(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params;
    
    // Verify authentication
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decodedToken = await adminAuth.verifyIdToken(token);
    const userId = decodedToken.uid;

    // Verify workspace access
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const workspaceData = workspaceDoc.data();
    
    // Check if user is a member or owner
    const isMember = workspaceData?.ownerId === userId || workspaceData?.members?.includes(userId);
    if (!isMember) {
      return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    }

    // Get datastore ID from workspace
    const searchConfig = workspaceData?.searchConfig;
    if (!searchConfig?.dataStoreId) {
      return NextResponse.json({ error: 'No datastore configured' }, { status: 404 });
    }

    // Get datastore statistics
    console.log(`[API] Fetching datastore stats for workspace ${workspaceId}`);
    const stats = await vertexSearchService.getDatastoreStats(searchConfig.dataStoreId);

    return NextResponse.json({
      documentCount: stats.documentCount,
      datastoreSize: stats.datastoreSize || null,
      dataStoreId: searchConfig.dataStoreId,
    });
  } catch (error) {
    console.error('[API] Error fetching datastore stats:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch datastore stats' },
      { status: 500 }
    );
  }
}

