import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { vertexSearchService } from '@/services/vertex-search-service';

export async function POST(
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

    // Get URLs from request body
    const body = await request.json();
    const { urls } = body;

    if (!Array.isArray(urls) || urls.length === 0) {
      return NextResponse.json({ error: 'URLs array is required' }, { status: 400 });
    }

    // Get datastore ID from workspace
    const searchConfig = workspaceData?.searchConfig;
    if (!searchConfig?.dataStoreId) {
      return NextResponse.json({ error: 'No datastore configured' }, { status: 404 });
    }

    // Trigger re-crawling
    console.log(`[API] Triggering re-crawl for ${urls.length} URL(s) in workspace ${workspaceId}`);
    await vertexSearchService.recrawlUrls(searchConfig.dataStoreId, urls);

    return NextResponse.json({
      success: true,
      message: `Re-crawl initiated for ${urls.length} URL(s)`,
      dataStoreId: searchConfig.dataStoreId,
    });
  } catch (error) {
    console.error('[API] Error re-crawling URLs:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to re-crawl URLs' },
      { status: 500 }
    );
  }
}

