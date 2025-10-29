import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { Campaign } from '@/types/database';
import { checkAICredits } from '@/lib/quota-helpers';

const adminDb = getAdminDb();

interface BrandContext {
  workspaceId: string;
  brandName: string; // Required for AI generation
}

// Calculate profile completion (must match frontend logic)
function calculateProfileCompletion(profile: Record<string, unknown>): number {
  const requiredFields = [
    { field: profile.brandName as string | undefined, weight: 2 },
    { field: profile.industry as string | undefined, weight: 1 },
    { field: profile.mission as string | undefined, weight: 2 },
    { field: profile.values as string | undefined, weight: 1 },
    { field: profile.targetAudience as string | undefined, weight: 2 },
    { field: profile.toneOfVoice as string | undefined, weight: 1 },
    { field: profile.brandPersonality as string | undefined, weight: 1 },
    { field: profile.keyMessages as string | undefined, weight: 1 },
    { field: profile.contentThemes as string | undefined, weight: 1 },
  ];

  const totalWeight = requiredFields.reduce((sum, item) => sum + item.weight, 0);
  const filledWeight = requiredFields.reduce((sum, item) => {
    return sum + (item.field && String(item.field).trim() ? item.weight : 0);
  }, 0);

  return Math.round((filledWeight / totalWeight) * 100);
}

// Helper function to calculate posting dates based on campaign frequency
function calculatePostingDates(
  startDate: Date,
  endDate: Date,
  frequency: Campaign['postFrequency'],
  numberOfPosts?: number
): Date[] {
  const dates: Date[] = [];
  const start = new Date(startDate);
  const end = new Date(endDate);
  
  // If numberOfPosts is specified, distribute evenly
  if (numberOfPosts) {
    const totalDays = Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
    const daysBetweenPosts = Math.floor(totalDays / numberOfPosts);
    
    for (let i = 0; i < numberOfPosts; i++) {
      const postDate = new Date(start);
      postDate.setDate(start.getDate() + (i * daysBetweenPosts));
      
      // Set a default time (9:00 AM)
      postDate.setHours(9, 0, 0, 0);
      
      if (postDate <= end) {
        dates.push(postDate);
      }
    }
    return dates;
  }
  
  // Calculate based on frequency
  const currentDate = new Date(start);
  currentDate.setHours(9, 0, 0, 0); // Default to 9:00 AM
  
  while (currentDate <= end) {
    dates.push(new Date(currentDate));
    
    const updatedDate = new Date(currentDate);
    switch (frequency) {
      case 'daily':
        updatedDate.setDate(currentDate.getDate() + 1);
        break;
      case 'weekly':
        updatedDate.setDate(currentDate.getDate() + 7);
        break;
      case 'bi-weekly':
        updatedDate.setDate(currentDate.getDate() + 14);
        break;
      case 'monthly':
        updatedDate.setMonth(currentDate.getMonth() + 1);
        break;
      case 'custom':
        // For custom, default to weekly
        updatedDate.setDate(currentDate.getDate() + 7);
        break;
    }
    // Update currentDate for next iteration
    currentDate.setTime(updatedDate.getTime());
  }
  
  return dates;
}

// This function is now a simple passthrough to the dedicated content generation endpoint
async function generateAIContent(
  campaign: Campaign,
  brandContext: BrandContext,
  postNumber: number,
  totalPosts: number
): Promise<{ content: string; tokenUsage: { creditsUsed: number } }> {
  try {
    // Directly call the content generation endpoint
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
    const response = await fetch(`${baseUrl}/api/posts/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        workspaceId: brandContext.workspaceId,
        brandName: brandContext.brandName,
        campaign: {
          name: campaign.name,
          description: campaign.description,
        },
        postNumber,
        totalPosts,
        targetAudience: campaign.settings?.targetAudience,
        contentTheme: campaign.settings?.contentTheme,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`AI generation failed: ${response.statusText} - ${errorText}`);
    }

    const data = await response.json();
    
    if (!data.success || !data.content) {
      throw new Error('Invalid response from AI generation');
    }

    // Content is already cleaned by the generate-brand-content endpoint
    // Return both content and token usage for credit tracking
    return {
      content: data.content,
      tokenUsage: data.tokenUsage || { creditsUsed: 1 }, // Fallback to 1 credit if no usage data
    };
  } catch (error) {
    console.error('Error generating AI content:', error);
    // Re-throw the error instead of using fallback content
    // This ensures proper error handling and prevents silent failures
    throw error;
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const body = await request.json();
    const { userId, workspaceId, numberOfPosts, platforms: requestedPlatforms } = body;
    const campaignId = params.campaignId;

    // Validate required fields
    if (!userId || !workspaceId || !campaignId) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    // Fetch the campaign
    const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
    if (!campaignDoc.exists) {
      return NextResponse.json(
        { error: 'Campaign not found' },
        { status: 404 }
      );
    }

    const campaignData = campaignDoc.data();
    const campaign = {
      id: campaignDoc.id,
      ...campaignData,
      // Ensure dates are converted from Firestore Timestamps
      startDate: campaignData?.startDate?.toDate ? campaignData.startDate.toDate() : campaignData?.startDate,
      endDate: campaignData?.endDate?.toDate ? campaignData.endDate.toDate() : campaignData?.endDate,
    } as Campaign & { id: string };

    // Fetch brand profile to get brand name for accurate AI generation
    let brandName: string | undefined;
    let brandProfile: Record<string, unknown> | undefined;
    try {
      const brandProfileDoc = await adminDb
        .collection('brand_profiles')
        .where('workspaceId', '==', workspaceId)
        .limit(1)
        .get();
      
      if (!brandProfileDoc.empty) {
        brandProfile = brandProfileDoc.docs[0].data();
        brandName = brandProfile?.brandName as string | undefined;
      }
    } catch (error) {
      console.warn('Could not fetch brand profile:', error);
    }

    // Require brand profile exists
    if (!brandProfile || !brandName) {
      return NextResponse.json(
        { 
          error: 'Brand profile required',
          message: 'Please create a brand profile for this workspace before generating campaign posts. Go to Brand Settings to set up your brand profile.',
          completion: 0
        },
        { status: 400 }
      );
    }

    // Validate brand profile is 100% complete
    const profileCompletion = calculateProfileCompletion(brandProfile);
    if (profileCompletion < 100) {
      return NextResponse.json(
        { 
          error: 'Brand profile incomplete',
          message: `Your brand profile is only ${profileCompletion}% complete. Please complete all essential fields (Brand Name, Mission, Target Audience, Industry, Values, Tone, Personality, Key Messages, and Content Themes) to use AI generation.`,
          completion: profileCompletion
        },
        { status: 400 }
      );
    }

    const brandContext: BrandContext = {
      workspaceId,
      brandName,
    };

    // Fetch workspace to get selected social accounts
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) {
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 404 }
      );
    }

    const workspace = workspaceDoc.data();
    
    // Determine which platforms to post to
    let platforms: Array<'x' | 'linkedin' | 'facebook' | 'threads'> = [];
    
    if (requestedPlatforms && Array.isArray(requestedPlatforms) && requestedPlatforms.length > 0) {
      // Use requested platforms if provided
      platforms = requestedPlatforms;
      
      // Validate that requested platforms are actually connected
      const connectedPlatforms = [];
      if (workspace?.settings?.socialMediaConnections?.x && platforms.includes('x')) connectedPlatforms.push('x');
      if (workspace?.settings?.socialMediaConnections?.linkedin && platforms.includes('linkedin')) connectedPlatforms.push('linkedin');
      if (workspace?.settings?.socialMediaConnections?.facebook && platforms.includes('facebook')) connectedPlatforms.push('facebook');
      if (workspace?.settings?.socialMediaConnections?.threads && platforms.includes('threads')) connectedPlatforms.push('threads');
      
      platforms = connectedPlatforms as Array<'x' | 'linkedin' | 'facebook' | 'threads'>;
    } else {
      // Default to all connected platforms
      if (workspace?.settings?.socialMediaConnections?.x) platforms.push('x');
      if (workspace?.settings?.socialMediaConnections?.linkedin) platforms.push('linkedin');
      if (workspace?.settings?.socialMediaConnections?.facebook) platforms.push('facebook');
      if (workspace?.settings?.socialMediaConnections?.threads) platforms.push('threads');
    }

    if (platforms.length === 0) {
      return NextResponse.json(
        { error: 'No social media platforms connected or selected. Please connect at least one platform first.' },
        { status: 400 }
      );
    }

    // Calculate posting dates (dates already converted above)
    const postingDates = calculatePostingDates(
      campaign.startDate,
      campaign.endDate,
      campaign.postFrequency,
      numberOfPosts
    );

    // Filter out past dates
    const futureDates = postingDates.filter(date => date > new Date());

    if (futureDates.length === 0) {
      return NextResponse.json(
        { error: 'No future dates available for scheduling. Please check your campaign dates.' },
        { status: 400 }
      );
    }

    // Check if user has sufficient AI credits (estimate 1 credit per post)
    try {
      await checkAICredits(userId, futureDates.length);
    } catch (error) {
      return NextResponse.json(
        { 
          error: error instanceof Error ? error.message : 'Insufficient AI credits',
          requiredCredits: futureDates.length,
        },
        { status: 403 }
      );
    }

    const generatedPosts: Array<{
      postId: string;
      scheduledFor: string;
      content: string;
      platforms: string[];
      taskName?: string;
    }> = [];
    const errors: string[] = [];
    let totalCreditsUsed = 0;

    // Generate and schedule posts
    for (let i = 0; i < futureDates.length; i++) {
      const scheduledDate = futureDates[i];
      
      try {
        // Generate AI content for this post using Discovery Engine RAG
        const result = await generateAIContent(
          campaign,
          brandContext,
          i + 1,
          futureDates.length
        );

        // Track credits used for this post
        totalCreditsUsed += result.tokenUsage.creditsUsed;

        // Create the post in Firestore
        const postData = {
          workspaceId,
          campaignId,
          ownerId: userId,
          content: {
            text: result.content,
          },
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

        // Schedule the Cloud Task
        try {
          const taskName = await CloudTasksService.schedulePost(postId, scheduledDate);
          
          // Update the post with the task name
          await postRef.update({
            cloudTaskName: taskName,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedBy: userId,
          });

          generatedPosts.push({
            postId,
            scheduledFor: scheduledDate.toISOString(),
            content: result.content.substring(0, 100) + '...', // Preview
            platforms,
            taskName,
          });
        } catch (taskError) {
          console.error(`Error creating Cloud Task for post ${postId}:`, taskError);
          
          // Update post status to indicate task creation failed
          await postRef.update({
            status: 'failed',
            errorMessage: 'Failed to schedule task',
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
            updatedBy: userId,
          });

          errors.push(`Post ${i + 1}: Failed to schedule task`);
        }
      } catch (error) {
        console.error(`Error generating post ${i + 1}:`, error);
        errors.push(`Post ${i + 1}: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }

    // Deduct AI credits from user account
    if (totalCreditsUsed > 0) {
      try {
        // Update user's AI credits in Firestore
        await adminDb.collection('users').doc(userId).update({
          aiCreditsUsed: admin.firestore.FieldValue.increment(totalCreditsUsed),
        });
        console.log(`✅ Deducted ${totalCreditsUsed} AI credits from user ${userId}`);
      } catch (error) {
        console.error('❌ Error deducting AI credits:', error);
        // Don't fail the request if credit deduction fails, just log it
      }
    }

    // Determine success status based on results
    const allSucceeded = generatedPosts.length === futureDates.length;
    const someSucceeded = generatedPosts.length > 0;
    
    return NextResponse.json({
      success: someSucceeded, // Partial success is still success
      message: allSucceeded 
        ? `Successfully generated all ${generatedPosts.length} posts`
        : someSucceeded
        ? `Generated ${generatedPosts.length} out of ${futureDates.length} posts. ${errors.length} failed.`
        : 'Failed to generate any posts',
      posts: generatedPosts,
      errors: errors.length > 0 ? errors : undefined,
      totalGenerated: generatedPosts.length,
      totalScheduled: futureDates.length,
      totalFailed: errors.length,
      platforms,
      creditsUsed: totalCreditsUsed,
    }, { 
      status: allSucceeded ? 200 : someSucceeded ? 207 : 500 
    });

  } catch (error) {
    console.error('Error generating campaign posts:', error);
    return NextResponse.json(
      { 
        error: 'Failed to generate posts',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

