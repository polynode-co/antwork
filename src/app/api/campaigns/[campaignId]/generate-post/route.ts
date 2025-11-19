import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { Campaign } from '@/types/database';
import { checkAICredits } from '@/lib/quota-helpers';

const adminDb = getAdminDb();

interface BrandContext {
  workspaceId: string;
  brandName: string;
}

async function generateAIContent(
  campaign: Campaign,
  brandContext: BrandContext,
  planDetails?: {
    postStructure?: string;
    theme?: string;
    primaryPurpose?: string;
    toneOfVoice?: string;
    targetAudience?: string[];
    length?: string;
  }
): Promise<{ content: string; tokenUsage: { creditsUsed: number } }> {
  try {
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
        targetAudience: planDetails?.targetAudience?.[0] || campaign.settings?.targetAudience,
        contentTheme: planDetails?.theme || campaign.settings?.contentTheme,
        postStructure: planDetails?.postStructure,
        primaryPurpose: planDetails?.primaryPurpose,
        toneOfVoice: planDetails?.toneOfVoice,
        length: planDetails?.length,
        includeHashtags: campaign.settings?.includeHashtags,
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

    return {
      content: data.content,
      tokenUsage: data.tokenUsage || { creditsUsed: 1 },
    };
  } catch (error) {
    console.error('Error generating AI content:', error);
    throw error;
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const body = await request.json();
    const { userId, workspaceId, planPost } = body;
    const campaignId = params.campaignId;

    // Validate required fields
    if (!userId || !workspaceId || !campaignId || !planPost) {
      return NextResponse.json(
        { error: 'Missing required fields: userId, workspaceId, campaignId, and planPost are required' },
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
      startDate: campaignData?.startDate?.toDate ? campaignData.startDate.toDate() : campaignData?.startDate,
      endDate: campaignData?.endDate?.toDate ? campaignData.endDate.toDate() : campaignData?.endDate,
    } as Campaign & { id: string };

    // Fetch brand DNA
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

    if (!brandDna || !brandName) {
      return NextResponse.json(
        { 
          error: 'Brand DNA required',
          message: 'Please create a Brand DNA for this workspace before generating campaign posts.',
        },
        { status: 400 }
      );
    }

    // Brand DNA completion check removed - AI generation can work with partial Brand DNA
    // const profileCompletion = calculateProfileCompletion(brandDna);
    // if (profileCompletion < 100) {
    //   return NextResponse.json(
    //     { 
    //       error: 'Brand DNA incomplete',
    //       message: `Your Brand DNA is only ${profileCompletion}% complete. Please complete all essential fields.`,
    //       completion: profileCompletion
    //     },
    //     { status: 400 }
    //   );
    // }

    const brandIdentity = brandDna?.brandIdentity as { branding?: { logo?: string } } | undefined;
    const logoUrl = brandIdentity?.branding?.logo;
    if (!logoUrl) {
      return NextResponse.json(
        { 
          error: 'Brand logo required',
          message: 'A brand logo is required to generate AI content.',
        },
        { status: 400 }
      );
    }

    const brandContext: BrandContext = {
      workspaceId,
      brandName,
    };

    // Parse the plan post
    const scheduledDate = new Date(planPost.scheduledFor);
    if (planPost.suggestedTime) {
      const [hours, minutes] = planPost.suggestedTime.split(':');
      scheduledDate.setHours(parseInt(hours || '9'), parseInt(minutes || '0'), 0, 0);
    }

    // Determine agreed platforms from campaign settings
    const agreedPlatforms = campaign.settings?.platforms || ['x']
    
    // Filter post platforms to only include agreed platforms
    let postPlatforms: string[]
    if (Array.isArray(planPost.platforms) && planPost.platforms.length > 0) {
      // Filter to only include platforms that were agreed upon
      postPlatforms = planPost.platforms.filter((p: string) => agreedPlatforms.includes(p))
      // If filtering removed all platforms, use all agreed platforms
      if (postPlatforms.length === 0) {
        postPlatforms = agreedPlatforms
      }
    } else {
      // No platforms specified, use all agreed platforms
      postPlatforms = agreedPlatforms
    }
    
    // Check if user has sufficient AI credits (1 credit per post)
    try {
      await checkAICredits(userId, 1);
    } catch (error) {
      return NextResponse.json(
        { 
          error: error instanceof Error ? error.message : 'Insufficient AI credits',
          requiredCredits: 1,
        },
        { status: 403 }
      );
    }

    // Generate AI content for this post using plan details
    const planDetails = {
      postStructure: Array.isArray(planPost.postStructure) ? planPost.postStructure[0] : planPost.postStructure,
      theme: Array.isArray(planPost.theme) ? planPost.theme[0] : planPost.theme,
      primaryPurpose: Array.isArray(planPost.primaryPurpose) ? planPost.primaryPurpose[0] : planPost.primaryPurpose,
      toneOfVoice: Array.isArray(planPost.toneOfVoice) ? planPost.toneOfVoice[0] : planPost.toneOfVoice,
      targetAudience: Array.isArray(planPost.targetAudience) 
        ? planPost.targetAudience.filter((aud: unknown): aud is string => typeof aud === 'string')
        : planPost.targetAudience 
        ? [planPost.targetAudience].filter((aud: unknown): aud is string => typeof aud === 'string')
        : undefined,
      length: planPost.length,
    };

    // Log plan details being used for this post
    console.log('📋 Generating post with plan details:', {
      postStructure: planDetails.postStructure,
      theme: planDetails.theme,
      primaryPurpose: planDetails.primaryPurpose,
      toneOfVoice: planDetails.toneOfVoice,
      targetAudience: planDetails.targetAudience,
      length: planDetails.length,
      scheduledFor: scheduledDate.toISOString(),
      platforms: postPlatforms,
    });

    const result = await generateAIContent(
      campaign,
      brandContext,
      planDetails
    );

    // Create the post in Firestore as DRAFT
    const postData = {
      workspaceId,
      campaignId,
      ownerId: userId,
      content: {
        text: result.content,
      },
      scheduledFor: admin.firestore.Timestamp.fromDate(scheduledDate),
      platforms: postPlatforms,
      status: 'draft',
      // Save planning labels from plan details
      primaryPurpose: planDetails.primaryPurpose || null,
      postStructure: planDetails.postStructure || null,
      theme: planDetails.theme || null,
      toneOfVoice: planDetails.toneOfVoice || null,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      createdBy: userId,
      updatedBy: userId,
    };

    const postRef = await adminDb.collection('posts').add(postData);
    const postId = postRef.id;

    // Deduct AI credits
    if (result.tokenUsage.creditsUsed > 0) {
      try {
        await adminDb.collection('users').doc(userId).update({
          aiCreditsUsed: admin.firestore.FieldValue.increment(result.tokenUsage.creditsUsed),
        });
      } catch (error) {
        console.error('Error deducting AI credits:', error);
      }
    }

    // Update campaign status to 'in_review' if this is the first post being generated
    // Check if campaign currently has no posts (this is the first one)
    const existingPosts = await adminDb.collection('posts')
      .where('campaignId', '==', campaignId)
      .get();
    
    // If this is the first post, update campaign status to 'in_review'
    if (existingPosts.size === 1) {
      try {
        await adminDb.collection('campaigns').doc(campaignId).update({
          status: 'in_review',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      } catch (error) {
        console.error('Error updating campaign status:', error);
        // Don't fail the request if status update fails
      }
    }

    return NextResponse.json({
      success: true,
      postId,
      scheduledFor: scheduledDate.toISOString(),
      content: result.content.substring(0, 100) + '...',
      platforms: postPlatforms,
      creditsUsed: result.tokenUsage.creditsUsed,
    });

  } catch (error) {
    console.error('Error generating post:', error);
    return NextResponse.json(
      { 
        error: 'Failed to generate post',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

