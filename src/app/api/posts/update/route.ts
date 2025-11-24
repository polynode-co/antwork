import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const { postId, content, scheduledFor, platforms, userId, textSuggestions, platformTexts } = body;

    if (!postId) {
      return NextResponse.json(
        { error: 'Post ID is required' },
        { status: 400 }
      );
    }

    // Get the existing post
    const postRef = adminDb.collection('posts').doc(postId);
    const postDoc = await postRef.get();

    if (!postDoc.exists) {
      return NextResponse.json(
        { error: 'Post not found' },
        { status: 404 }
      );
    }

    const postData = postDoc.data();
    
    // Prevent editing of published or failed posts
    const postStatus = postData?.status;
    if (postStatus === 'published' || postStatus === 'failed') {
      return NextResponse.json(
        { error: 'Cannot edit posts that have been published or failed' },
        { status: 403 }
      );
    }
    
    // Check if any platform has been published or failed
    const platformStatus = postData?.platformStatus;
    if (platformStatus) {
      const platformStatuses = Object.values(platformStatus);
      const hasPublished = platformStatuses.some((status: unknown) => {
        if (status === 'success') return true;
        if (typeof status === 'object' && status !== null && 'status' in status) {
          return status.status === 'success';
        }
        return false;
      });
      const hasFailed = platformStatuses.some((status: unknown) => {
        if (status === 'failed') return true;
        if (typeof status === 'object' && status !== null && 'status' in status) {
          return status.status === 'failed';
        }
        return false;
      });
      
      if (hasPublished || hasFailed) {
        return NextResponse.json(
          { error: 'Cannot edit posts that have been published or failed' },
          { status: 403 }
        );
      }
    }
    
    // Only allow updating scheduled or draft posts
    if (postStatus !== 'scheduled' && postStatus !== 'draft') {
      return NextResponse.json(
        { error: 'Can only update scheduled or draft posts' },
        { status: 400 }
      );
    }

    // Prepare update data
    const updateData: Record<string, unknown> = {
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedBy: userId,
    };

    if (content !== undefined) {
      updateData.content = content;
    }

    if (platforms !== undefined) {
      updateData.platforms = platforms;
    }

    if (textSuggestions !== undefined) {
      if (textSuggestions === null) {
        // Explicitly delete the textSuggestions field
        updateData.textSuggestions = admin.firestore.FieldValue.delete();
      } else {
        updateData.textSuggestions = textSuggestions;
      }
    }

    if (platformTexts !== undefined) {
      updateData.platformTexts = platformTexts;
    }

    // Handle schedule time update
    let newTaskNames: { [platform: string]: string } | undefined;
    if (scheduledFor !== undefined) {
      const newScheduledDate = new Date(scheduledFor);
      
      if (isNaN(newScheduledDate.getTime())) {
        return NextResponse.json(
          { error: 'Invalid scheduledFor date' },
          { status: 400 }
        );
      }

      if (newScheduledDate <= new Date()) {
        return NextResponse.json(
          { error: 'Scheduled time must be in the future' },
          { status: 400 }
        );
      }

      updateData.scheduledFor = admin.firestore.Timestamp.fromDate(newScheduledDate);

      // Only update Cloud Tasks if post is scheduled (not draft)
      if (postData?.status === 'scheduled') {
        const platformsToUse = platforms !== undefined ? platforms : postData?.platforms || [];
        
        // Update the Cloud Tasks
        const oldTaskNames = postData?.cloudTaskNames || (postData?.cloudTaskName ? { legacy: postData.cloudTaskName } : undefined);
        let newTaskNames: { [platform: string]: string } | undefined;
        
        if (oldTaskNames) {
          try {
            newTaskNames = await CloudTasksService.updateScheduledPost(
              oldTaskNames,
              postId,
              newScheduledDate,
              platformsToUse
            );
            updateData.cloudTaskNames = newTaskNames;
            // Remove legacy cloudTaskName if it exists
            if (postData?.cloudTaskName) {
              updateData.cloudTaskName = admin.firestore.FieldValue.delete();
            }
          } catch (taskError) {
            console.error('Error updating Cloud Tasks:', taskError);
            
            // If task update fails, mark the post as failed
            await postRef.update({
              status: 'failed',
              errorMessage: 'Failed to update task schedule',
              updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              updatedBy: userId,
            });

            return NextResponse.json(
              { 
                error: 'Failed to update task schedule',
                details: taskError instanceof Error ? taskError.message : 'Unknown error'
              },
              { status: 500 }
            );
          }
        } else {
          // If there's no existing task, create new ones
          try {
            newTaskNames = await CloudTasksService.schedulePost(postId, newScheduledDate, platformsToUse);
            updateData.cloudTaskNames = newTaskNames;
          } catch (taskError) {
            console.error('Error creating Cloud Tasks:', taskError);
            return NextResponse.json(
              { 
                error: 'Failed to create tasks',
                details: taskError instanceof Error ? taskError.message : 'Unknown error'
              },
              { status: 500 }
            );
          }
        }
      }
      // For draft posts, don't create/update Cloud Tasks yet
    }

    // Update the post
    await postRef.update(updateData);

    return NextResponse.json({
      success: true,
      postId,
      taskNames: newTaskNames,
    });

  } catch (error) {
    console.error('Error updating post:', error);
    return NextResponse.json(
      { 
        error: 'Failed to update post',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

