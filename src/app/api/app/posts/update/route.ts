import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { isMediaRequired } from '@/lib/platforms/common/media-specs';
import { validateTextForPlatform, type Platform } from '@/lib/platforms/common/text-validations';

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

    // CRITICAL: Validate content (media and text) if content or platforms are being updated
    // This must happen BEFORE updating the post in Firestore or Cloud Tasks
    // If validation fails, we return early and NO post update occurs, NO Cloud Tasks are updated
    const isUpdatingContent = content !== undefined;
    const isUpdatingPlatforms = platforms !== undefined;
    const platformsToValidate = platforms !== undefined ? platforms : postData?.platforms || [];
    const contentToValidate = content !== undefined ? content : postData?.content;
    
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
          const knownPlatforms = ['x', 'twitter', 'linkedin', 'facebook', 'instagram', 'threads', 'youtube', 'tiktok', 'pinterest', 'reddit'];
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
      }
      
      // If validation fails, return BEFORE updating post in Firestore
      // This ensures NO post document is updated in the database
      if (platformsMissingMedia.length > 0) {
        const platformList = platformsMissingMedia.join(', ');
        return NextResponse.json(
          { 
            error: `${platformList} requires an image or video to be attached`,
            details: `The following platform(s) require media: ${platformList}. Please add media to your post.`
          },
          { status: 400 }
        );
      }
      
      // Validate text length for all platforms
      const postText = contentToValidate?.text?.trim() || '';
      const textValidationErrors: string[] = [];
      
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
          const knownPlatforms: Platform[] = ['x', 'linkedin', 'facebook', 'threads', 'instagram', 'youtube', 'tiktok', 'pinterest', 'reddit'];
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
          textValidationErrors.push(`${displayName}: ${validation.error || `Text exceeds ${platformName} character limit`}`);
        }
      }
      
      // If validation fails, return BEFORE updating post in Firestore
      // This ensures NO post document is updated in the database
      if (textValidationErrors.length > 0) {
        const errorMessage = textValidationErrors.length === 1
          ? textValidationErrors[0]
          : `Text validation failed for ${textValidationErrors.length} platform(s): ${textValidationErrors.join('; ')}`;
        return NextResponse.json(
          { 
            error: errorMessage,
            details: textValidationErrors.join('; ')
          },
          { status: 400 }
        );
      }
    }

    // Only reach this point if all validations passed
    // Update the post in Firestore - this will only execute if validation succeeded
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

