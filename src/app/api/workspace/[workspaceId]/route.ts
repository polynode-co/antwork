import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { StorageService } from '@/services/storage-service';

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

    // Delete workspace logo from storage if it exists
    if (workspaceData?.logoUrl) {
      try {
        await StorageService.deleteWorkspaceLogo(workspaceData.logoUrl);
      } catch (error) {
        console.warn('Error deleting workspace logo:', error);
        // Continue with deletion even if logo deletion fails
      }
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
        const cloudTaskName = postData?.cloudTaskName;
        
        // Cancel the Cloud Task if it exists
        if (cloudTaskName) {
          try {
            await CloudTasksService.cancelScheduledPost(cloudTaskName);
            console.log(`Cancelled Cloud Task: ${cloudTaskName}`);
          } catch (taskError) {
            // Log error but don't fail the delete operation
            // The task might have already been executed or manually deleted
            console.warn('Error cancelling Cloud Task (continuing with post deletion):', taskError);
          }
        }
        
        await postDoc.ref.delete();
      }
      
      // Delete the campaign
      await campaignDoc.ref.delete();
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



