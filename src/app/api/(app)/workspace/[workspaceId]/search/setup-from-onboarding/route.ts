import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { vertexSearchService } from '@/services/vertex-search-service';
import type { SearchConfig } from '@/types/database';

/**
 * Setup Vertex AI Search for a workspace using URLs from onboarding
 * POST /api/workspace/[workspaceId]/search/setup-from-onboarding
 */
export async function POST(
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

    // Get the workspace to verify ownership
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const workspaceData = workspaceDoc.data();
    
    // Check if user is owner or admin
    const isOwner = workspaceData?.ownerId === userId;
    const memberDetails = workspaceData?.memberDetails || [];
    const userMember = memberDetails.find((m: { userId: string; role: string }) => m.userId === userId);
    const isAdmin = userMember?.role === 'admin';

    if (!isOwner && !isAdmin) {
      return NextResponse.json(
        { error: 'Only workspace owners and admins can setup search' },
        { status: 403 }
      );
    }

    // Check if search is already configured
    if (workspaceData?.searchConfig) {
      return NextResponse.json({
        success: true,
        message: 'Search already configured',
        searchConfig: workspaceData.searchConfig,
      });
    }

    // Get brand DNA to retrieve website and selected pages
    const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
    const brandDnaDoc = await brandDnaRef.get();

    if (!brandDnaDoc.exists) {
      return NextResponse.json(
        { error: 'Brand DNA not found. Please complete onboarding first.' },
        { status: 404 }
      );
    }

    const brandDna = brandDnaDoc.data();
    const website = brandDna?.brandIdentity?.website;
    const selectedPages = brandDna?.brandIdentity?.selectedPages || [];

    if (!website) {
      return NextResponse.json(
        { error: 'Website not found in brand DNA' },
        { status: 400 }
      );
    }

    if (selectedPages.length === 0) {
      return NextResponse.json(
        { error: 'No pages selected for indexing' },
        { status: 400 }
      );
    }

    console.log(`[Setup From Onboarding] Creating datastore for ${website} with ${selectedPages.length} pages`);

    // Normalize domain (remove protocol, trailing slash, etc.)
    const domain = website.replace(/^https?:\/\//, '').replace(/\/$/, '').split('/')[0];

    // Create Data Store with selected URLs
    const dataStoreId = await vertexSearchService.createDataStoreWithUrls(
      workspaceId,
      domain,
      selectedPages
    );

    console.log(`[Setup From Onboarding] Successfully created datastore: ${dataStoreId}`);

    // Update workspace with search config
    const now = Timestamp.now().toDate();
    const searchConfig: SearchConfig = {
      dataStoreId,
      status: 'verification_pending',
      domain,
      createdAt: now,
      updatedAt: now,
    };

    await workspaceRef.update({
      searchConfig,
      updatedAt: now,
    });

    console.log(`✅ Vertex AI Search setup complete for workspace ${workspaceId}`);

    return NextResponse.json({
      success: true,
      searchConfig,
      message: 'Search setup completed successfully',
    });

  } catch (error) {
    console.error('[Setup From Onboarding] Error:', error);
    
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    
    // Check for quota errors
    if (errorMessage.includes('quota') || errorMessage.includes('Resource exhausted')) {
      return NextResponse.json(
        { error: 'GCP quota exceeded. Please contact support.' },
        { status: 429 }
      );
    }

    return NextResponse.json(
      { error: `Failed to setup search: ${errorMessage}` },
      { status: 500 }
    );
  }
}



