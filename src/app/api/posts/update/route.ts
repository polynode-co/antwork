import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const { postId, content, scheduledFor, platforms, userId } = body;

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
    
    // Only allow updating scheduled or draft posts
    if (postData?.status !== 'scheduled' && postData?.status !== 'draft') {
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

    // Handle schedule time update
    let newTaskName: string | undefined;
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

      // Only update Cloud Task if post is scheduled (not draft)
      if (postData?.status === 'scheduled') {
        // Update the Cloud Task
        const oldTaskName = postData?.cloudTaskName;
        if (oldTaskName) {
          try {
            newTaskName = await CloudTasksService.updateScheduledPost(
              oldTaskName,
              postId,
              newScheduledDate
            );
            updateData.cloudTaskName = newTaskName;
          } catch (taskError) {
            console.error('Error updating Cloud Task:', taskError);
            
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
          // If there's no existing task, create a new one
          try {
            newTaskName = await CloudTasksService.schedulePost(postId, newScheduledDate);
            updateData.cloudTaskName = newTaskName;
          } catch (taskError) {
            console.error('Error creating Cloud Task:', taskError);
            return NextResponse.json(
              { 
                error: 'Failed to create task',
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
      taskName: newTaskName,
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

