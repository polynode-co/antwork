import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { vertexSearchService } from '@/services/vertex-search-service';
import { DatastoreLimitService } from '@/services/datastore-limit-service';
import { EmailService } from '@/services/email-service';
import type { SearchConfig } from '@/types/database';
import type { DatastoreTaskPayload } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

/**
 * Verify request is from Cloud Tasks
 */
function verifyCloudTasksRequest(): boolean {
  const headersList = headers();
  const taskName = headersList.get('X-CloudTasks-TaskName');
  const queueName = headersList.get('X-CloudTasks-QueueName');

  return !!(taskName && queueName);
}

/**
 * POST /api/tasks/workspace/[workspaceId]/create-datastore
 *
 * Cloud Tasks handler for datastore creation.
 * This endpoint is called by Cloud Tasks, not directly by clients.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  const { workspaceId } = params;

  try {
    // Verify request is from Cloud Tasks
    if (!verifyCloudTasksRequest()) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Tasks' },
        { status: 401 }
      );
    }

    const payload: DatastoreTaskPayload = await request.json();
    const { userId, website } = payload;

    // Validate required fields
    if (!userId || !workspaceId || !website) {
      // Return 400 for validation errors - no retry
      return NextResponse.json(
        { error: 'Missing required fields: userId, workspaceId, and website are required' },
        { status: 400 }
      );
    }

    console.log(`[Datastore Task] Starting datastore creation for workspace ${workspaceId}`);

    // Get the workspace
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      // Return 400 - permanent error, no retry
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 400 }
      );
    }

    const workspaceData = workspaceDoc.data();
    if (workspaceData?.isActive === false) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 400 });
    }

    // Check if search is already configured
    if (workspaceData?.searchConfig?.dataStoreId) {
      console.log(`[Datastore Task] Search already configured for workspace ${workspaceId}`);
      return NextResponse.json({
        success: true,
        message: 'Search already configured',
        dataStoreId: workspaceData.searchConfig.dataStoreId,
      });
    }

    // Update workspace to show datastore creation is in progress
    await workspaceRef.update({
      'searchConfig.status': 'provisioning',
      'searchConfig.createdAt': admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Normalize URL for API calls
    const urlString = website.startsWith('http://') || website.startsWith('https://')
      ? website
      : `https://${website}`;

    // Get recommended pages using intelligent mapping
    let pagesToIndex: string[] = [];
    try {
      console.log(`[Datastore Task] Mapping website and selecting pages for ${urlString}`);

      // Call the intelligent-map-website API internally
      const baseUrl = process.env.APP_URL || 'http://localhost:3000';

      // For Cloud Tasks, we need to make an internal API call
      // We'll use the admin SDK to bypass auth since this is a trusted internal call
      const mapResponse = await fetch(`${baseUrl}/api/workspace/${workspaceId}/intelligent-map-website`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // Use admin token for internal calls
          'X-Internal-Request': 'true',
        },
        body: JSON.stringify({
          website: urlString,
          // Pass userId for internal authorization
          internalUserId: userId,
        }),
      });

      if (!mapResponse.ok) {
        const errorData = await mapResponse.json().catch(() => ({}));
        throw new Error(errorData.error || `Intelligent mapping failed with status: ${mapResponse.status}`);
      }

      const mapData = await mapResponse.json();
      console.log(`[Datastore Task] AI selected ${mapData.recommendedUrls?.length || 0} pages`);

      if (mapData.recommendedUrls && mapData.recommendedUrls.length > 0) {
        pagesToIndex = mapData.recommendedUrls;
        console.log(`[Datastore Task] Using ${pagesToIndex.length} AI-recommended pages`);
      } else if (mapData.allLinks && mapData.allLinks.length > 0) {
        // Fallback to first 100 pages if AI didn't return recommendations
        pagesToIndex = mapData.allLinks.slice(0, 100).map((link: { url: string }) => link.url);
        console.log(`[Datastore Task] Fallback: Using first ${pagesToIndex.length} discovered pages`);
      }
    } catch (error) {
      console.error('[Datastore Task] Error during intelligent mapping:', error);

      // Update workspace to show error
      await workspaceRef.update({
        'searchConfig.status': 'failed',
        'searchConfig.error': error instanceof Error ? error.message : 'Failed to discover pages',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // Return 500 for transient errors - Cloud Tasks will retry
      return NextResponse.json(
        { error: 'Failed to discover pages from website' },
        { status: 500 }
      );
    }

    // If no pages found, return error
    if (pagesToIndex.length === 0) {
      await workspaceRef.update({
        'searchConfig.status': 'failed',
        'searchConfig.error': 'No pages available for indexing',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // Return 400 - permanent error, no retry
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
        `⚠️ [Datastore Task] Page limit exceeded. ` +
        `Requested: ${limitResult.requestedCount}, Limit: ${pageLimit}, Indexing: ${pagesToIndex.length}`
      );
    }

    // Update brand DNA with page limit
    const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
    await brandDnaRef.update({
      'brandIdentity.pageLimit': pageLimit,
      updatedAt: Timestamp.now(),
    });

    // Normalize domain
    const domain = website.replace(/^https?:\/\//, '').replace(/\/$/, '').split('/')[0];

    console.log(`[Datastore Task] Creating datastore for ${domain} with ${pagesToIndex.length} pages (limit: ${pageLimit})`);

    // Create Data Store with selected URLs
    let dataStoreId: string;
    try {
      dataStoreId = await vertexSearchService.createDataStoreWithUrls(
        workspaceId,
        domain,
        pagesToIndex
      );
      console.log(`[Datastore Task] Successfully created datastore: ${dataStoreId}`);
    } catch (error) {
      console.error('[Datastore Task] Error creating datastore:', error);

      const errorMessage = error instanceof Error ? error.message : 'Unknown error';

      // Check for quota errors - these are transient
      if (errorMessage.includes('quota') || errorMessage.includes('Resource exhausted')) {
        await workspaceRef.update({
          'searchConfig.status': 'failed',
          'searchConfig.error': 'GCP quota exceeded. Will retry.',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        // Return 500 for transient errors - Cloud Tasks will retry
        return NextResponse.json(
          { error: 'GCP quota exceeded' },
          { status: 500 }
        );
      }

      // Check for already exists - this is actually success
      if (errorMessage.includes('ALREADY_EXISTS')) {
        console.log('[Datastore Task] Datastore already exists, treating as success');
        // Extract datastore ID from error or generate it
        const sanitizedDomain = domain.replace(/[^a-z0-9]/gi, '-').toLowerCase();
        dataStoreId = `${sanitizedDomain}-${workspaceId}`.substring(0, 63);
      } else {
        await workspaceRef.update({
          'searchConfig.status': 'failed',
          'searchConfig.error': errorMessage,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        // Return 500 for other errors - Cloud Tasks will retry
        return NextResponse.json(
          { error: `Failed to create datastore: ${errorMessage}` },
          { status: 500 }
        );
      }
    }

    // Update workspace with search config
    const now = Timestamp.now().toDate();
    const searchConfig: SearchConfig = {
      dataStoreId,
      status: 'verification_pending',
      domain,
      pageLimit,
      indexedPagesCount: pagesToIndex.length,
      createdAt: now,
      updatedAt: now,
    };

    await workspaceRef.update({
      searchConfig,
      updatedAt: now,
    });

    console.log(`✅ [Datastore Task] Vertex AI Search setup complete for workspace ${workspaceId}`);

    // Send admin notification (non-blocking)
    try {
      const userDoc = await adminDb.collection('users').doc(userId).get();
      const userData = userDoc.data();

      await EmailService.sendDatastoreCreationNotification({
        workspaceId,
        workspaceName: workspaceData?.name || 'Unknown Workspace',
        domain,
        dataStoreId,
        userEmail: userData?.email || 'unknown@email.com',
        userName: userData?.displayName || 'Unknown User',
        indexedPagesCount: pagesToIndex.length,
        pageLimit,
      });
      console.log('[Datastore Task] Admin notification email sent');
    } catch (emailError) {
      // Log but don't fail the request
      console.error('[Datastore Task] Failed to send admin notification:', emailError);
    }

    return NextResponse.json({
      success: true,
      dataStoreId,
      message: 'Datastore creation completed successfully',
      pageLimit,
      indexedPages: pagesToIndex.length,
      limitExceeded: limitResult.limitExceeded,
    });

  } catch (error) {
    console.error('[Datastore Task] Unexpected error:', error);

    // Update workspace status to failed
    try {
      const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
      await workspaceRef.update({
        'searchConfig.status': 'failed',
        'searchConfig.error': error instanceof Error ? error.message : 'Unexpected error during datastore creation',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (updateError) {
      console.error('[Datastore Task] Error updating workspace status:', updateError);
    }

    // Return 500 for transient errors - Cloud Tasks will retry
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create datastore' },
      { status: 500 }
    );
  }
}
