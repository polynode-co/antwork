import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { vertexSearchService } from '@/services/vertex-search-service';
import { DatastoreLimitService } from '@/services/datastore-limit-service';
import { EmailService } from '@/services/email-service';
import type { SearchConfig } from '@/types/database';

// Helper function to serialize dates properly
const serializeSearchConfig = (config: SearchConfig | { createdAt?: Date | { toDate?: () => Date }; updatedAt?: Date | { toDate?: () => Date }; lastVerificationCheck?: Date | { toDate?: () => Date } }) => {
  const serializeDate = (date?: Date | { toDate?: () => Date }): string | undefined => {
    if (!date) return undefined;
    if (date instanceof Date) return date.toISOString();
    if (typeof date === 'object' && 'toDate' in date && typeof date.toDate === 'function') {
      return date.toDate().toISOString();
    }
    return undefined;
  };

  return {
    ...config,
    createdAt: serializeDate(config.createdAt),
    updatedAt: serializeDate(config.updatedAt),
    lastVerificationCheck: serializeDate(config.lastVerificationCheck),
  };
};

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
        searchConfig: serializeSearchConfig(workspaceData.searchConfig),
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

    if (!website) {
      return NextResponse.json(
        { error: 'Website not found in brand DNA' },
        { status: 400 }
      );
    }

    // Get recommended pages using intelligent mapping
    let pagesToIndex: string[] = [];
    try {
      // Normalize URL for API call
      const urlString = website.startsWith('http://') || website.startsWith('https://')
        ? website
        : `https://${website}`;
      
      // Call the intelligent-map-website API to get AI-selected pages
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
      console.log(`[Setup From Onboarding] Mapping website and selecting pages...`);
      
      const mapResponse = await fetch(`${baseUrl}/api/workspace/${workspaceId}/intelligent-map-website`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ website: urlString }),
      });
      
      if (!mapResponse.ok) {
        throw new Error(`Intelligent mapping failed with status: ${mapResponse.status}`);
      }
      
      const mapData = await mapResponse.json();
      console.log(`[Setup From Onboarding] AI selected ${mapData.recommendedUrls?.length || 0} pages`);
      
      if (mapData.recommendedUrls && mapData.recommendedUrls.length > 0) {
        // Use AI-recommended pages
        pagesToIndex = mapData.recommendedUrls;
        console.log(`[Setup From Onboarding] Using ${pagesToIndex.length} AI-recommended pages`);
        console.log(`[Setup From Onboarding] AI Reason: ${mapData.reason || 'N/A'}`);
      } else if (mapData.allLinks && mapData.allLinks.length > 0) {
        // Fallback to first 100 pages if AI didn't return recommendations
        pagesToIndex = mapData.allLinks.slice(0, 100).map((link: { url: string }) => link.url);
        console.log(`[Setup From Onboarding] Fallback: Using first ${pagesToIndex.length} discovered pages`);
      }
    } catch (error) {
      console.error('[Setup From Onboarding] Error during intelligent mapping:', error);
      return NextResponse.json(
        { error: 'Failed to discover pages from website. Please try again later.' },
        { status: 500 }
      );
    }
    
    // If no pages found, return error
    if (pagesToIndex.length === 0) {
      return NextResponse.json(
        { error: 'No pages available for indexing. Could not discover pages from website.' },
        { status: 400 }
      );
    }

    // Enforce page limit based on subscription plan
    const limitResult = await DatastoreLimitService.enforcePageLimit(workspaceId, pagesToIndex);
    pagesToIndex = limitResult.allowedPages;
    const pageLimit = limitResult.pageLimit;

    if (limitResult.limitExceeded) {
      console.log(
        `⚠️ [Setup From Onboarding] Page limit exceeded. ` +
        `Requested: ${limitResult.requestedCount}, Limit: ${pageLimit}, Indexing: ${pagesToIndex.length}`
      );
    }

    // Save the page limit to brand DNA (but not selectedPages)
    await brandDnaRef.update({
      'brandIdentity.pageLimit': pageLimit,
      updatedAt: Timestamp.now(),
    });

    console.log(`[Setup From Onboarding] Creating datastore for ${website} with ${pagesToIndex.length} pages (limit: ${pageLimit})`);


    // Normalize domain (remove protocol, trailing slash, etc.)
    const domain = website.replace(/^https?:\/\//, '').replace(/\/$/, '').split('/')[0];

    // Create Data Store with selected URLs (enforced with limit)
    const dataStoreId = await vertexSearchService.createDataStoreWithUrls(
      workspaceId,
      domain,
      pagesToIndex
    );


    console.log(`[Setup From Onboarding] Successfully created datastore: ${dataStoreId}`);

    // Update workspace with search config
    const now = Timestamp.now().toDate();
    const searchConfig: SearchConfig = {
      dataStoreId,
      status: 'verification_pending',
      domain,
      pageLimit, // Store the page limit
      indexedPagesCount: pagesToIndex.length, // Store initial count
      createdAt: now,
      updatedAt: now,
    };

    await workspaceRef.update({
      searchConfig,
      updatedAt: now,
    });

    console.log(`✅ Vertex AI Search setup complete for workspace ${workspaceId}`);

    // Send admin notification about the new datastore (non-blocking)
    try {
      // Get user profile for email notification
      const userDoc = await adminDb.collection('users').doc(userId).get();
      const userData = userDoc.data();
      
      await EmailService.sendDatastoreCreationNotification({
        workspaceId,
        workspaceName: workspaceData?.name || 'Unknown Workspace',
        domain,
        dataStoreId,
        userEmail: userData?.email || decodedToken.email || 'unknown@email.com',
        userName: userData?.displayName || decodedToken.name || 'Unknown User',
        indexedPagesCount: pagesToIndex.length,
        pageLimit,
      });
      console.log('[Setup From Onboarding] Admin notification email sent');
    } catch (emailError) {
      // Log but don't fail the request
      console.error('[Setup From Onboarding] Failed to send admin notification:', emailError);
    }

    // Prepare response with limit information
    interface SetupResponse {
      success: boolean;
      searchConfig: ReturnType<typeof serializeSearchConfig>;
      message: string;
      pageLimit: number;
      indexedPages: number;
      limitExceeded?: boolean;
      warning?: string;
    }

    const response: SetupResponse = {
      success: true,
      searchConfig: serializeSearchConfig(searchConfig),
      message: 'Search setup completed successfully',
      pageLimit,
      indexedPages: pagesToIndex.length,
    };

    // If limit was exceeded, add a warning
    if (limitResult.limitExceeded) {
      response.limitExceeded = true;
      response.warning = `Your plan allows up to ${pageLimit} pages. ${pagesToIndex.length} of ${limitResult.requestedCount} pages were indexed.`;
    }

    return NextResponse.json(response);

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



