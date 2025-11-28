import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { isMediaRequired } from '@/lib/platforms/common/media-specs';

const adminDb = getAdminDb();

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { userId, workspaceId, campaignId, content, scheduledFor, platforms, status } = body;

    // Validate required fields (campaignId is optional, content can be empty for drafts)
    const isDraft = status === 'draft';
    if (!userId || !workspaceId || !scheduledFor || platforms === undefined) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    // For non-draft posts, platforms array must not be empty
    if (!isDraft && (!Array.isArray(platforms) || platforms.length === 0)) {
      return NextResponse.json(
        { error: 'Platforms are required for scheduled posts' },
        { status: 400 }
      );
    }

    // For non-draft posts, content is required
    if (!isDraft && !content) {
      return NextResponse.json(
        { error: 'Content is required for scheduled posts' },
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

    // For scheduled posts, check if scheduled time is in the future
    if (!isDraft && scheduledDate <= new Date()) {
      return NextResponse.json(
        { error: 'Scheduled time must be in the future' },
        { status: 400 }
      );
    }

    // Validate media requirements for platforms that require media (e.g., Instagram)
    // This must happen BEFORE creating Cloud Tasks to prevent unnecessary task creation
    if (!isDraft && platforms && Array.isArray(platforms) && platforms.length > 0) {
      const mediaUrls = content?.mediaUrls || [];
      const hasMedia = mediaUrls.length > 0;
      
      console.log('Validating media requirements:', {
        platformsCount: platforms.length,
        platforms: platforms,
        mediaUrlsCount: mediaUrls.length,
        mediaUrls: mediaUrls,
        hasMedia
      });
      
      // Check each platform to see if it requires media
      const platformsMissingMedia: string[] = [];
      
      for (const platformOrId of platforms) {
        // Skip if it's not a string
        if (typeof platformOrId !== 'string') continue;
        
        let platformName: string | null = null;
        let accountName: string | null = null;
        
        // Try to find the account to get the platform name
        try {
          const accountSnap = await adminDb.collection('social_accounts').doc(platformOrId).get();
          if (accountSnap.exists) {
            const accountData = accountSnap.data();
            if (accountData?.platform && accountData.workspaceId === workspaceId) {
              platformName = accountData.platform.toLowerCase();
              accountName = accountData.accountName || platformName;
            }
          }
        } catch {
          // If lookup fails, treat as account ID that might not exist yet
          // Check if it's a known platform name instead
          const knownPlatforms = ['x', 'twitter', 'linkedin', 'facebook', 'instagram', 'threads', 'youtube', 'tiktok', 'pinterest', 'reddit'];
          if (knownPlatforms.includes(platformOrId.toLowerCase())) {
            platformName = platformOrId.toLowerCase();
            accountName = platformName;
          }
        }
        
        // If we couldn't determine the platform, skip validation for this item
        // (it might be an invalid account ID, but we'll let the publish endpoint handle that)
        if (!platformName) {
          console.log(`Skipping validation for platform/account ID: ${platformOrId} (could not determine platform)`);
          continue;
        }
        
        // Check if this platform requires media
        const requiresMedia = isMediaRequired(platformName);
        console.log(`Platform ${platformName} (${accountName || platformOrId}): requiresMedia=${requiresMedia}, hasMedia=${hasMedia}`);
        
        if (requiresMedia && !hasMedia) {
          platformsMissingMedia.push(accountName || platformName);
        }
      }
      
      // If any platforms require media but none is provided, fail before creating Cloud Tasks
      if (platformsMissingMedia.length > 0) {
        const platformList = platformsMissingMedia.join(', ');
        console.error(`❌ Validation failed: Platforms requiring media have no media attached: ${platformList}`);
        return NextResponse.json(
          { 
            error: `${platformList} requires an image or video to be attached`,
            details: `The following platform(s) require media: ${platformList}. Please add media to your post before publishing.`
          },
          { status: 400 }
        );
      }
      
      console.log('✓ Media requirements validation passed');
    }

    // Create the post in Firestore
    const postData = {
      workspaceId,
      campaignId,
      ownerId: userId,
      content: content || { text: '' },
      scheduledFor: admin.firestore.Timestamp.fromDate(scheduledDate),
      platforms,
      status: status || 'scheduled',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      createdBy: userId,
      updatedBy: userId,
    };

    const postRef = await adminDb.collection('posts').add(postData);
    const postId = postRef.id;

    // Only schedule Cloud Tasks for scheduled posts (not drafts)
    if (!isDraft) {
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
    }

    // For draft posts, return without task names
    return NextResponse.json({
      success: true,
      postId,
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

