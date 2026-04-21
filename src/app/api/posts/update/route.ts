import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { isMediaRequired, findUnsupportedMediaForPlatform } from '@/lib/platforms/common/media-specs';
import { validateTextForPlatform, type Platform } from '@/lib/platforms/common/text-validations';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

const adminDb = getAdminDb();

export async function PUT(request: NextRequest) {
  try {
    // Verify authentication and subscription
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response
    }
    const authenticatedUserId = authResult.userId;

    const body = await request.json();
    const { postId, content, scheduledFor, platforms, userId, textSuggestions, platformTexts, platformMetadata, status } = body;

    if (!postId) {
      return NextResponse.json(
        { error: 'Post ID is required' },
        { status: 400 }
      );
    }

    // If userId is provided in body, verify it matches authenticated user
    if (userId && authenticatedUserId !== userId) {
      return NextResponse.json(
        { error: 'Unauthorized - User ID mismatch' },
        { status: 403 }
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
    
    // Prevent editing of published posts
    const postStatus = postData?.status;
    if (postStatus === 'published') {
      return NextResponse.json(
        { error: 'Cannot edit posts that have been published' },
        { status: 403 }
      );
    }
    
    // Failed posts CAN be edited (to fix and retry)
    // Draft and scheduled posts can be edited, but check if any platform has been published
    if (postStatus === 'draft' || postStatus === 'scheduled' || postStatus === 'failed') {
      // Check if any platform has been published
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
        
        // If any platform published, cannot edit/delete
        if (hasPublished) {
          return NextResponse.json(
            { error: 'Cannot edit posts that have been published' },
            { status: 403 }
          );
        }
      }
    } else {
      // Only allow updating draft, scheduled, or failed posts
      return NextResponse.json(
        { error: 'Can only update draft, scheduled, or failed posts' },
        { status: 400 }
      );
    }

    // Prepare update data
    const updateData: Record<string, unknown> = {
      updatedAt: admin.firestore.Timestamp.now(),
      updatedBy: userId,
    };

    if (content !== undefined) {
      updateData.content = content;
    }

    if (platforms !== undefined) {
      updateData.platforms = platforms;
    }

    // Validate content (media and text) if content or platforms are being updated
    // Collect warnings but don't block the save - posts should be saved regardless of validation errors
    const isUpdatingContent = content !== undefined;
    const isUpdatingPlatforms = platforms !== undefined;
    const platformsToValidate = platforms !== undefined ? platforms : postData?.platforms || [];
    const contentToValidate = content !== undefined ? content : postData?.content;
    const validationWarnings: string[] = [];
    
    if ((isUpdatingContent || isUpdatingPlatforms) && Array.isArray(platformsToValidate) && platformsToValidate.length > 0) {
      // Validate media requirements
      const mediaUrls = contentToValidate?.mediaUrls || [];
      const hasMedia = mediaUrls.length > 0;
      const platformsMissingMedia: string[] = [];
      
      for (const platformOrId of platformsToValidate) {
        if (typeof platformOrId !== 'string') continue;
        
        let platformName: string | null = null;
        let accountName: string | null = null;
        
        try {
          const accountSnap = await adminDb.collection('social_accounts').doc(platformOrId).get();
          if (accountSnap.exists) {
            const accountData = accountSnap.data();
            if (accountData?.platform) {
              platformName = accountData.platform.toLowerCase();
              accountName = accountData.accountName || platformName;
            }
          }
        } catch {
          const knownPlatforms = ['x', 'twitter', 'linkedin', 'facebook', 'instagram', 'threads', 'youtube', 'tiktok', 'pinterest'];
          if (knownPlatforms.includes(platformOrId.toLowerCase())) {
            platformName = platformOrId.toLowerCase();
            accountName = platformName;
          }
        }
        
        if (!platformName) continue;
        
        const requiresMedia = isMediaRequired(platformName);
        if (requiresMedia && !hasMedia) {
          platformsMissingMedia.push(accountName || platformName);
        }

        if (hasMedia) {
          const unsupported = findUnsupportedMediaForPlatform(platformName, mediaUrls);
          if (unsupported.length > 0) {
            const displayName = accountName || platformName;
            const types = Array.from(new Set(unsupported.map(u => u.mediaType))).join(', ');
            validationWarnings.push(`${displayName} does not support ${types} files`);
          }
        }
      }

      // Collect media validation warnings instead of blocking
      if (platformsMissingMedia.length > 0) {
        const platformList = platformsMissingMedia.join(', ');
        validationWarnings.push(`${platformList} requires an image or video to be attached`);
      }
      
      // Validate text length for all platforms
      const postText = contentToValidate?.text?.trim() || '';
      
      for (const platformOrId of platformsToValidate) {
        if (typeof platformOrId !== 'string') continue;
        
        let platformName: Platform | null = null;
        let accountName: string | null = null;
        
        try {
          const accountSnap = await adminDb.collection('social_accounts').doc(platformOrId).get();
          if (accountSnap.exists) {
            const accountData = accountSnap.data();
            if (accountData?.platform) {
              platformName = accountData.platform.toLowerCase() as Platform;
              accountName = accountData.accountName || platformName;
            }
          }
        } catch {
          const knownPlatforms: Platform[] = ['x', 'linkedin', 'facebook', 'threads', 'instagram', 'youtube', 'tiktok', 'pinterest'];
          const lowerPlatform = platformOrId.toLowerCase();
          if (knownPlatforms.includes(lowerPlatform as Platform)) {
            platformName = lowerPlatform as Platform;
            accountName = platformName;
          }
        }
        
        if (!platformName) continue;
        
        const validation = validateTextForPlatform(platformName, postText);
        if (!validation.valid) {
          const displayName = accountName || platformName.charAt(0).toUpperCase() + platformName.slice(1);
          validationWarnings.push(`${displayName}: ${validation.error || `Text exceeds ${platformName} character limit`}`);
        }
      }
    }

    // Update the post in Firestore - posts are saved regardless of validation warnings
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

    if (platformMetadata !== undefined) {
      updateData.platformMetadata = platformMetadata;
    }

    if (status !== undefined) {
      updateData.status = status;
    }
    
    // Store validation warnings in the post document for reference
    if (validationWarnings.length > 0) {
      updateData.validationWarnings = validationWarnings;
    } else {
      // Clear validation warnings if there are none
      updateData.validationWarnings = admin.firestore.FieldValue.delete();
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

      // Cloud Tasks does not permit creating tasks more than 30 days from today
      // Validate that scheduled date is not more than 30 days in the future
      const maxDate = new Date();
      maxDate.setDate(maxDate.getDate() + 30);
      if (newScheduledDate > maxDate) {
        return NextResponse.json(
          { 
            error: 'Posts cannot be scheduled more than 30 days in the future',
            details: 'Cloud Tasks limitation: Maximum scheduling window is 30 days'
          },
          { status: 400 }
        );
      }

      updateData.scheduledFor = admin.firestore.Timestamp.fromDate(newScheduledDate);

      // Update Cloud Tasks if post is scheduled (either already scheduled or being changed to scheduled)
      const willBeScheduled = status === 'scheduled' || (status === undefined && postData?.status === 'scheduled');
      if (willBeScheduled) {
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
              updatedAt: admin.firestore.Timestamp.now(),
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
      warnings: validationWarnings.length > 0 ? validationWarnings : undefined,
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

