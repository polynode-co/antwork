import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp, FieldValue } from 'firebase-admin/firestore';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { serverErrorResponse } from '@/lib/api-error';

const adminDb = getAdminDb();

export async function POST(request: NextRequest) {
  // Hoisted above the try so the catch can attribute the failure to a
  // person. An `$exception` with no distinctId cannot be joined to the
  // user, their plan, or the session replay that produced it.
  let authenticatedUserId: string | undefined;
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    authenticatedUserId = authResult.userId;

    const body = await request.json();
    const { postIds } = body;

    // Use authenticated user ID instead of body parameter
    const userId = authenticatedUserId;

    if (!postIds || !Array.isArray(postIds) || postIds.length === 0) {
      return NextResponse.json(
        { error: 'postIds array is required' },
        { status: 400 }
      );
    }

    const results: Array<{
      postId: string;
      success: boolean;
      error?: string;
    }> = [];

    // Process each post
    for (const postId of postIds) {
      try {
        // Fetch the post
        const postDoc = await adminDb.collection('posts').doc(postId).get();
        
        if (!postDoc.exists) {
          results.push({
            postId,
            success: false,
            error: 'Post not found',
          });
          continue;
        }

        const postData = postDoc.data();

        // Authorization: the caller must belong to the post's workspace.
        if (!(await isWorkspaceMember(userId, postData?.workspaceId))) {
          results.push({
            postId,
            success: false,
            error: 'Forbidden - not a member of this post\'s workspace',
          });
          continue;
        }

        // Verify post is in scheduled status (approved)
        if (postData?.status !== 'scheduled') {
          results.push({
            postId,
            success: false,
            error: `Post is not in scheduled status (current: ${postData?.status})`,
          });
          continue;
        }

        // Cancel the post's Cloud Task if any.
        const cloudTaskName = postData?.cloudTaskName as string | undefined;
        if (cloudTaskName) {
          await CloudTasksService.cancelScheduledPost(cloudTaskName);
        }

        const updateData: Record<string, unknown> = {
          status: 'draft',
          updatedAt: Timestamp.now(),
          updatedBy: userId,
        };
        if (cloudTaskName) {
          updateData.cloudTaskName = FieldValue.delete();
        }
        
        await postDoc.ref.update(updateData);

        results.push({
          postId,
          success: true,
        });
      } catch (error) {
        // error-reporting: log-only — per-item inside a batch; the failure is
        // recorded in the response body
        console.error('Error processing post %s:', postId, error);
        results.push({
          postId,
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    const successCount = results.filter(r => r.success).length;
    const failureCount = results.filter(r => !r.success).length;

    return NextResponse.json({
      success: successCount > 0,
      message: `Disapproved ${successCount} post(s)${failureCount > 0 ? `, ${failureCount} failed` : ''}`,
      results,
      successCount,
      failureCount,
    });

  } catch (error) {
    return serverErrorResponse(error, 'api.posts.disapprove', {
      distinctId: authenticatedUserId,
      body: {
        error: 'Failed to disapprove posts',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
    });
  }
}

