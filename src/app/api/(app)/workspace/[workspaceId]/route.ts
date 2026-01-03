import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { StorageService } from '@/services/storage-service';
import { vertexSearchService } from '@/services/vertex-search-service';

const adminDb = getAdminDb();

export async function DELETE(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params;
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get('userId');

    if (!userId) {
      return NextResponse.json(
        { error: 'User ID is required' },
        { status: 400 }
      );
    }

    // Get the workspace to check ownership and get logo URL
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 404 }
      );
    }

    const workspaceData = workspaceDoc.data();
    
    // Verify ownership
    if (workspaceData?.ownerId !== userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

    // Delete workspace logo from storage if it exists in brand DNA
    try {
      const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
      const brandDnaDoc = await brandDnaRef.get();
      if (brandDnaDoc.exists) {
        const brandDna = brandDnaDoc.data();
        const logoUrl = brandDna?.brandIdentity?.branding?.logo;
        if (logoUrl) {
          await StorageService.deleteWorkspaceLogo(logoUrl);
        }
      }
    } catch (error) {
      console.warn('Error deleting workspace logo:', error);
      // Continue with deletion even if logo deletion fails
    }

    // Delete Vertex AI Search datastore if it exists
    try {
      const dataStoreId = workspaceData?.searchConfig?.dataStoreId;
      if (dataStoreId) {
        console.log(`[Workspace Delete] Deleting Vertex AI datastore: ${dataStoreId}`);
        await vertexSearchService.deleteDataStore(dataStoreId);
        console.log(`[Workspace Delete] Successfully deleted Vertex AI datastore: ${dataStoreId}`);
      }
    } catch (error) {
      console.warn('Error deleting Vertex AI datastore:', error);
      // Continue with deletion even if datastore deletion fails
      // This is important because:
      // 1. The datastore might already be deleted
      // 2. There might be permission issues
      // 3. We don't want to block workspace deletion due to GCP issues
    }

    // Get all campaigns in this workspace
    const campaignsQuery = await adminDb.collection('campaigns')
      .where('workspaceId', '==', workspaceId)
      .get();

    // Delete all posts for each campaign and cancel Cloud Tasks
    for (const campaignDoc of campaignsQuery.docs) {
      const campaignId = campaignDoc.id;
      
      // Get all posts for this campaign
      const postsQuery = await adminDb.collection('posts')
        .where('campaignId', '==', campaignId)
        .get();
      
      // Delete each post and cancel any associated Cloud Tasks
      for (const postDoc of postsQuery.docs) {
        const postData = postDoc.data();
        // Cancel Cloud Tasks if they exist (handle both old single task and new multiple tasks)
        const cloudTaskNames = postData?.cloudTaskNames;
        const legacyCloudTaskName = postData?.cloudTaskName;
        
        if (cloudTaskNames) {
          // New format: multiple tasks per platform
          await CloudTasksService.cancelScheduledPostTasks(cloudTaskNames);
        } else if (legacyCloudTaskName) {
          // Legacy format: single task
          await CloudTasksService.cancelScheduledPost(legacyCloudTaskName);
        }
        
        await postDoc.ref.delete();
      }
      
      // Delete the campaign plan if it exists
      try {
        const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
        if (planDoc.exists) {
          await planDoc.ref.delete();
        }
      } catch (planError) {
        console.error(`Error deleting campaign plan ${campaignId}:`, planError);
      }
      
      // Delete the campaign
      await campaignDoc.ref.delete();
    }

    // Delete brand DNA document
    try {
      const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
      const brandDnaDoc = await brandDnaRef.get();
      if (brandDnaDoc.exists) {
        await brandDnaRef.delete();
        console.log(`[Workspace Delete] Deleted brand DNA for workspace: ${workspaceId}`);
      }
    } catch (error) {
      console.warn('Error deleting brand DNA:', error);
      // Continue with deletion even if brand DNA deletion fails
    }

    // Finally, delete the workspace itself
    await workspaceRef.delete();

    return NextResponse.json({
      success: true,
      workspaceId,
    });

  } catch (error) {
    console.error('Error deleting workspace:', error);
    return NextResponse.json(
      { 
        error: 'Failed to delete workspace',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}



