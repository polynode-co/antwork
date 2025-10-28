import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { Campaign } from '@/types/database';

const adminDb = getAdminDb();

interface BrandContext {
  workspaceId: string;
  brandName?: string;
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
): Promise<string> {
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
    return data.content;
  } catch (error) {
    console.error('Error generating AI content:', error);
    // Return a fallback template
    return `${campaign.name} - Post ${postNumber}

Join us as we ${campaign.description || 'share valuable insights and updates'}.

${campaign.settings?.contentTheme ? `#${campaign.settings.contentTheme.replace(/\s+/g, '')}` : ''}`;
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

    // Fetch brand profile to get brand name for accurate Discovery Engine filtering
    let brandName: string | undefined;
    try {
      const brandProfileDoc = await adminDb
        .collection('brand_profiles')
        .where('workspaceId', '==', workspaceId)
        .limit(1)
        .get();
      
      if (!brandProfileDoc.empty) {
        brandName = brandProfileDoc.docs[0].data()?.brandName;
      }
    } catch (error) {
      console.warn('Could not fetch brand name:', error);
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

    const generatedPosts: Array<{
      postId: string;
      scheduledFor: string;
      content: string;
      platforms: string[];
      taskName?: string;
    }> = [];
    const errors: string[] = [];

    // Generate and schedule posts
    for (let i = 0; i < futureDates.length; i++) {
      const scheduledDate = futureDates[i];
      
      try {
        // Generate AI content for this post using Discovery Engine RAG
        const content = await generateAIContent(
          campaign,
          brandContext,
          i + 1,
          futureDates.length
        );

        // Create the post in Firestore
        const postData = {
          workspaceId,
          campaignId,
          ownerId: userId,
          content: {
            text: content,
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
            content: content.substring(0, 100) + '...', // Preview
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

    return NextResponse.json({
      success: true,
      message: `Generated ${generatedPosts.length} posts out of ${futureDates.length} scheduled dates`,
      posts: generatedPosts,
      errors: errors.length > 0 ? errors : undefined,
      totalGenerated: generatedPosts.length,
      totalScheduled: futureDates.length,
      platforms,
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

