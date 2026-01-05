import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import type { URLMaps } from '@/types/database';

/**
 * GET /api/workspace/[workspaceId]/url-maps
 * Get URL maps for a workspace (discoverable and selected pages)
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params;

    // Get URL maps
    const urlMapsRef = adminDb.collection('url_maps').doc(workspaceId);
    const urlMapsDoc = await urlMapsRef.get();

    if (!urlMapsDoc.exists) {
      return NextResponse.json(
        { error: 'URL maps not found' },
        { status: 404 }
      );
    }

    const urlMaps = urlMapsDoc.data() as URLMaps;

    return NextResponse.json(urlMaps);
  } catch (error) {
    console.error('[URL Maps API] Error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { error: `Failed to get URL maps: ${errorMessage}` },
      { status: 500 }
    );
  }
}

