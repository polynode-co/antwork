import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { userId, workspaceId, campaignId, content, scheduledFor, platforms } = body;

    // Validate required fields (campaignId is optional)
    if (!userId || !workspaceId || !content || !scheduledFor || !platforms) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    // Parse the scheduledFor date
    const scheduledDate = new Date(scheduledFor);
    if (isNaN(scheduledDate.getTime())) {
      return NextResponse.json(
        { error: 'Invalid scheduledFor date' },
        { status: 400 }
      );
    }

    // Check if scheduled time is in the future
    if (scheduledDate <= new Date()) {
      return NextResponse.json(
        { error: 'Scheduled time must be in the future' },
        { status: 400 }
      );
    }

    // Create the post in Firestore
    const postData = {
      workspaceId,
      campaignId,
      ownerId: userId,
      content,
      scheduledFor: admin.firestore.Timestamp.fromDate(scheduledDate),
      platforms,
      status: 'scheduled',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      createdBy: userId,
      updatedBy: userId,
    };

    const postRef = await adminDb.collection('posts').add(postData);
    const postId = postRef.id;

    // Schedule the Cloud Tasks (one per platform)
    let taskNames: { [platform: string]: string } | undefined;
    try {
      taskNames = await CloudTasksService.schedulePost(postId, scheduledDate, platforms);
      
      // Update the post with the task names
      await postRef.update({
        cloudTaskNames: taskNames,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedBy: userId,
      });
    } catch (taskError) {
      console.error('Error creating Cloud Task:', taskError);
      
      // Update post status to indicate task creation failed
      await postRef.update({
        status: 'failed',
        errorMessage: 'Failed to schedule task',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedBy: userId,
      });

      return NextResponse.json(
        { 
          error: 'Post created but failed to schedule task',
          postId,
          details: taskError instanceof Error ? taskError.message : 'Unknown error'
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      postId,
      taskNames,
      scheduledFor: scheduledDate.toISOString(),
    });

  } catch (error) {
    console.error('Error creating scheduled post:', error);
    return NextResponse.json(
      { 
        error: 'Failed to create post',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

