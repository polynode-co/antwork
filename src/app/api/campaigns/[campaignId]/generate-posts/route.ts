import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { Campaign } from '@/types/database';
import { checkAICredits } from '@/lib/quota-helpers';

const adminDb = getAdminDb();

interface BrandContext {
  workspaceId: string;
  brandName: string; // Required for AI generation
}

// Calculate profile completion (must match frontend logic)
function calculateProfileCompletion(brandDna: Record<string, unknown>): number {
  const brandIdentity = brandDna.brandIdentity as Record<string, unknown> | undefined;
  const targetAudience = brandDna.targetAudience as Record<string, unknown> | undefined;
  const contentGuidelines = brandDna.contentGuidelines as Record<string, unknown> | undefined;
  
  const requiredFields = [
    { field: brandIdentity?.brandName as string | undefined, weight: 2 },
    { field: brandIdentity?.industry as string | undefined, weight: 1 },
    { field: brandIdentity?.mission as string | undefined, weight: 2 },
    { field: Array.isArray(brandIdentity?.values) ? (brandIdentity.values.length > 0 ? brandIdentity.values.join(', ') : undefined) : (brandIdentity?.values as string | undefined), weight: 1 },
    { field: targetAudience ? (Object.keys(targetAudience).length > 0 ? 'hasTargetAudience' : undefined) : undefined, weight: 2 },
    { field: Array.isArray(contentGuidelines?.toneOfVoice) ? (contentGuidelines.toneOfVoice.length > 0 ? contentGuidelines.toneOfVoice.join(', ') : undefined) : undefined, weight: 1 },
    { field: contentGuidelines?.keyMessages as string | undefined, weight: 1 },
    { field: contentGuidelines?.contentThemes as string | undefined, weight: 1 },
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
  numberOfPosts?: number,
  preferredHour: number = 9,
  preferredMinute: number = 0
): Date[] {
  const dates: Date[] = [];
  const start = new Date(startDate);
  const end = new Date(endDate);
  
  // If numberOfPosts is specified, distribute evenly
  if (numberOfPosts) {
    const totalDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    const interval = numberOfPosts > 1 ? Math.floor(totalDays / numberOfPosts) : 0;
    
    for (let i = 0; i < numberOfPosts; i++) {
      const postDate = new Date(start);
      // Calculate days to add from the start date properly
      const daysToAdd = i * interval;
      postDate.setDate(postDate.getDate() + daysToAdd);
      
      // Set preferred time
      postDate.setHours(preferredHour, preferredMinute, 0, 0);
      
      // Only add if it's within the date range
      if (postDate >= start && postDate <= end) {
        dates.push(new Date(postDate));
      }
    }
    
    // Ensure we have at least one post on the start date if range is small
    if (dates.length === 0) {
      const postDate = new Date(start);
      postDate.setHours(preferredHour, preferredMinute, 0, 0);
      dates.push(postDate);
    }
    
    return dates;
  }
  
  // Calculate based on frequency
  const currentDate = new Date(start);
  currentDate.setHours(preferredHour, preferredMinute, 0, 0);
  
  // Normalize end date to end of day for comparison
  const endOfDay = new Date(end);
  endOfDay.setHours(23, 59, 59, 999);
  
  while (currentDate <= endOfDay) {
    dates.push(new Date(currentDate));
    
    const nextDate = new Date(currentDate);
    switch (frequency) {
      case 'daily':
        nextDate.setDate(currentDate.getDate() + 1);
        break;
      case 'weekly':
        nextDate.setDate(currentDate.getDate() + 7);
        break;
      case 'bi-weekly':
        nextDate.setDate(currentDate.getDate() + 14);
        break;
      case 'monthly':
        nextDate.setMonth(currentDate.getMonth() + 1);
        break;
      case 'custom':
        // For custom, default to weekly
        nextDate.setDate(currentDate.getDate() + 7);
        break;
    }
    nextDate.setHours(preferredHour, preferredMinute, 0, 0);
    currentDate.setTime(nextDate.getTime());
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
    const { userId, workspaceId, platforms: requestedPlatforms } = body;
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

    // Fetch brand DNA to get brand name for accurate AI generation
    let brandName: string | undefined;
    let brandDna: Record<string, unknown> | undefined;
    try {
      const brandDnaDoc = await adminDb
        .collection('brand_dna')
        .where('workspaceId', '==', workspaceId)
        .limit(1)
        .get();
      
      if (!brandDnaDoc.empty) {
        brandDna = brandDnaDoc.docs[0].data();
        const brandIdentity = brandDna?.brandIdentity as { brandName?: string } | undefined;
        brandName = brandIdentity?.brandName;
      }
    } catch (error) {
      console.warn('Could not fetch brand DNA:', error);
    }

    // Require brand DNA exists
    if (!brandDna || !brandName) {
      return NextResponse.json(
        { 
          error: 'Brand DNA required',
          message: 'Please create a Brand DNA for this workspace before generating campaign posts. Go to Brand DNA to set up your brand identity.',
          completion: 0
        },
        { status: 400 }
      );
    }

    // Validate brand profile is 100% complete
    const profileCompletion = calculateProfileCompletion(brandDna);
    if (profileCompletion < 100) {
      return NextResponse.json(
        { 
          error: 'Brand DNA incomplete',
          message: `Your Brand DNA is only ${profileCompletion}% complete. Please complete all essential fields (Brand Name, Mission, Target Audience, Industry, Values, Tone, Personality, Key Messages, and Content Themes) to use AI generation.`,
          completion: profileCompletion
        },
        { status: 400 }
      );
    }

    // Fetch workspace to get selected social accounts
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) {
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 404 }
      );
    }

    const workspace = workspaceDoc.data();
    
    // Check for logo URL in brand DNA (required for AI content generation)
    const brandIdentity = brandDna?.brandIdentity as { branding?: { logo?: string } } | undefined;
    const logoUrl = brandIdentity?.branding?.logo;
    if (!logoUrl) {
      return NextResponse.json(
        { 
          error: 'Brand logo required',
          message: 'A brand logo is required to generate AI content. Please upload a logo in your Brand DNA settings.',
          completion: profileCompletion
        },
        { status: 400 }
      );
    }

    const brandContext: BrandContext = {
      workspaceId,
      brandName,
    };
    
    // Determine which platforms to post to
    let platforms: Array<'x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest'> = [];
    
    if (requestedPlatforms && Array.isArray(requestedPlatforms) && requestedPlatforms.length > 0) {
      // Use requested platforms if provided
      platforms = requestedPlatforms;
      
      // Validate that requested platforms are actually connected
      const connectedPlatforms = [];
      if (workspace?.settings?.socialMediaConnections?.x && platforms.includes('x')) connectedPlatforms.push('x');
      if (workspace?.settings?.socialMediaConnections?.linkedin && platforms.includes('linkedin')) connectedPlatforms.push('linkedin');
      if (workspace?.settings?.socialMediaConnections?.facebook && platforms.includes('facebook')) connectedPlatforms.push('facebook');
      if (workspace?.settings?.socialMediaConnections?.threads && platforms.includes('threads')) connectedPlatforms.push('threads');
      if (workspace?.settings?.socialMediaConnections?.youtube && platforms.includes('youtube')) connectedPlatforms.push('youtube');
      if (workspace?.settings?.socialMediaConnections?.instagram && platforms.includes('instagram')) connectedPlatforms.push('instagram');
      if (workspace?.settings?.socialMediaConnections?.reddit && platforms.includes('reddit')) connectedPlatforms.push('reddit');
      if (workspace?.settings?.socialMediaConnections?.tiktok && platforms.includes('tiktok')) connectedPlatforms.push('tiktok');
      if (workspace?.settings?.socialMediaConnections?.pinterest && platforms.includes('pinterest')) connectedPlatforms.push('pinterest');
      
      platforms = connectedPlatforms as Array<'x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest'>;
    } else {
      // Default to all connected platforms
      if (workspace?.settings?.socialMediaConnections?.x) platforms.push('x');
      if (workspace?.settings?.socialMediaConnections?.linkedin) platforms.push('linkedin');
      if (workspace?.settings?.socialMediaConnections?.facebook) platforms.push('facebook');
      if (workspace?.settings?.socialMediaConnections?.threads) platforms.push('threads');
      if (workspace?.settings?.socialMediaConnections?.youtube) platforms.push('youtube');
      if (workspace?.settings?.socialMediaConnections?.instagram) platforms.push('instagram');
      if (workspace?.settings?.socialMediaConnections?.reddit) platforms.push('reddit');
      if (workspace?.settings?.socialMediaConnections?.tiktok) platforms.push('tiktok');
      if (workspace?.settings?.socialMediaConnections?.pinterest) platforms.push('pinterest');
    }

    if (platforms.length === 0) {
      return NextResponse.json(
        { error: 'No social media platforms connected or selected. Please connect at least one platform first.' },
        { status: 400 }
      );
    }

    // Extract preferred hours from campaign settings (default to 9 AM)
    const preferredHour = campaign.settings?.preferredHour ?? 9;
    const preferredMinute = campaign.settings?.preferredMinute ?? 0;

    // Calculate posting dates (dates already converted above).
    // If numberOfPosts is omitted, this produces inclusive dates based on frequency
    const postingDates = calculatePostingDates(
      campaign.startDate,
      campaign.endDate,
      campaign.postFrequency,
      undefined,
      preferredHour,
      preferredMinute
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

        // Create the post in Firestore as DRAFT (not scheduled yet)
        const postData = {
          workspaceId,
          campaignId,
          ownerId: userId,
          content: {
            text: result.content,
          },
          scheduledFor: admin.firestore.Timestamp.fromDate(scheduledDate),
          platforms,
          status: 'draft',
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          createdBy: userId,
          updatedBy: userId,
        };

        const postRef = await adminDb.collection('posts').add(postData);
        const postId = postRef.id;

        // Don't schedule Cloud Tasks here; approval flow will schedule them
        generatedPosts.push({
          postId,
          scheduledFor: scheduledDate.toISOString(),
          content: result.content.substring(0, 100) + '...',
          platforms,
        });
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

