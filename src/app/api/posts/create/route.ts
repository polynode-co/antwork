import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { userId, campaignId, content, scheduledFor, platforms } = body;

    // Debug: Log the content to see if mediaUrls are present
    console.log('Creating post with content:', {
      content,
      mediaUrls: content?.mediaUrls,
      mediaCount: content?.mediaUrls?.length || 0
    });

    // Validate required fields
    if (!userId || !campaignId || !content || !scheduledFor || !platforms) {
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
      campaignId,
      ownerId: userId,
      content,
      scheduledFor: admin.firestore.Timestamp.fromDate(scheduledDate),
      platforms,
      status: 'scheduled',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    const postRef = await adminDb.collection('posts').add(postData);
    const postId = postRef.id;

    // Schedule the Cloud Task
    let taskName: string | undefined;
    try {
      taskName = await CloudTasksService.schedulePost(postId, scheduledDate);
      
      // Update the post with the task name
      await postRef.update({
        cloudTaskName: taskName,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (taskError) {
      console.error('Error creating Cloud Task:', taskError);
      
      // Update post status to indicate task creation failed
      await postRef.update({
        status: 'failed',
        errorMessage: 'Failed to schedule task',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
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
      taskName,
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

