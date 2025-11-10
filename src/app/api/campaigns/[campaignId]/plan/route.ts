import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { Campaign, BrandDNA } from '@/types/database';
import { VertexAI } from '@google-cloud/vertexai';

const adminDb = getAdminDb();

// Initialize Vertex AI (same as posts/generate route)
const PROJECT_ID = 'antwork-app-dev-01';
const LOCATION = 'europe-west1';

const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: LOCATION,
});

interface PlannedPost {
  scheduledFor: string; // ISO date string
  contentFormat: string; // e.g., "Educational", "Promotional", "Behind the Scenes", etc.
  platforms: string[]; // e.g., ["x", "linkedin"]
  suggestedTime?: string; // e.g., "09:00"
  description?: string; // Brief description of what the post should be about
}

interface CampaignPlan {
  posts: PlannedPost[];
  strategy: string; // Overall campaign strategy description
  estimatedPosts: number;
}

// Helper function to calculate posting dates
function calculatePostingDates(
  startDate: Date,
  endDate: Date,
  postingFrequency: string
): Date[] {
  const dates: Date[] = [];
  const start = new Date(startDate);
  const end = new Date(endDate);
  
  // Parse posting frequency
  let intervalDays = 7; // default weekly
  if (postingFrequency.toLowerCase().includes('daily')) {
    intervalDays = 1;
  } else if (postingFrequency.toLowerCase().includes('weekly')) {
    intervalDays = 7;
  } else if (postingFrequency.toLowerCase().includes('bi-weekly')) {
    intervalDays = 14;
  } else if (postingFrequency.toLowerCase().includes('monthly')) {
    intervalDays = 30;
  }
  
  const currentDate = new Date(start);
  currentDate.setHours(9, 0, 0, 0); // Default to 9 AM
  
  while (currentDate <= end) {
    dates.push(new Date(currentDate));
    currentDate.setDate(currentDate.getDate() + intervalDays);
  }
  
  return dates;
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
      startDate: campaignData?.startDate?.toDate ? campaignData.startDate.toDate() : campaignData?.startDate,
      endDate: campaignData?.endDate?.toDate ? campaignData.endDate.toDate() : campaignData?.endDate,
    } as Campaign & { id: string };

    // Fetch brand DNA
    const brandDnaQuery = await adminDb
      .collection('brand_dna')
      .where('workspaceId', '==', workspaceId)
      .limit(1)
      .get();

    if (brandDnaQuery.empty) {
      return NextResponse.json(
        { error: 'Brand DNA not found' },
        { status: 404 }
      );
    }

    const brandDna = brandDnaQuery.docs[0].data() as BrandDNA;

    // Calculate posting dates
    const postingDates = calculatePostingDates(
      campaign.startDate,
      campaign.endDate,
      campaign.postFrequency || 'weekly'
    );

    // Get existing scheduled posts to avoid conflicts
    const existingPostsQuery = await adminDb
      .collection('posts')
      .where('workspaceId', '==', workspaceId)
      .where('status', 'in', ['draft', 'scheduled'])
      .get();

    const existingPosts = existingPostsQuery.docs.map(doc => {
      const data = doc.data();
      return {
        scheduledFor: data.scheduledFor?.toDate ? data.scheduledFor.toDate() : data.scheduledFor,
        platforms: data.platforms || [],
      };
    });

    // Prepare context for Gemini
    const campaignContext = {
      name: campaign.name,
      startDate: campaign.startDate.toISOString(),
      endDate: campaign.endDate.toISOString(),
      targetAudience: campaign.settings?.targetAudience || '',
      contentTheme: campaign.settings?.contentTheme || '',
      contentPurpose: Array.isArray(campaign.settings?.contentPurpose) 
        ? campaign.settings.contentPurpose.join(', ') 
        : campaign.settings?.contentPurpose || '',
      toneOfVoice: Array.isArray(campaign.settings?.toneOfVoice)
        ? campaign.settings.toneOfVoice.join(', ')
        : campaign.settings?.toneOfVoice || '',
      postStructure: Array.isArray(campaign.settings?.postStructure)
        ? campaign.settings.postStructure.join(', ')
        : campaign.settings?.postStructure || '',
      contentFormats: Array.isArray(campaign.settings?.contentFormats)
        ? campaign.settings.contentFormats.join(', ')
        : campaign.settings?.contentFormats || '',
      contentLength: campaign.settings?.contentLength || '',
      postingFrequency: campaign.postFrequency,
      platforms: requestedPlatforms || [],
      numberOfPosts: postingDates.length,
    };

    const brandContext = {
      brandName: brandDna.brandIdentity?.brandName || '',
      mission: brandDna.brandIdentity?.mission || '',
      values: Array.isArray(brandDna.brandIdentity?.values)
        ? brandDna.brandIdentity.values.join(', ')
        : brandDna.brandIdentity?.values || '',
      tone: brandDna.brandIdentity?.tone || '',
      keyMessages: brandDna.contentGuidelines?.keyMessages || '',
    };

    // Generate plan using Vertex AI (same as posts/generate route)
    const model = vertexAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
    });

    const prompt = `You are a social media campaign strategist. Create a detailed campaign plan for ${brandContext.brandName}.

CAMPAIGN DETAILS:
- Campaign Name: ${campaignContext.name}
- Start Date: ${campaignContext.startDate}
- End Date: ${campaignContext.endDate}
- Target Audience: ${campaignContext.targetAudience}
- Content Theme: ${campaignContext.contentTheme}
- Content Purpose: ${campaignContext.contentPurpose}
- Tone of Voice: ${campaignContext.toneOfVoice}
- Post Structure: ${campaignContext.postStructure}
- Content Formats: ${campaignContext.contentFormats}
- Content Length: ${campaignContext.contentLength}
- Posting Frequency: ${campaignContext.postingFrequency}
- Platforms: ${campaignContext.platforms.join(', ')}
- Number of Posts: ${campaignContext.numberOfPosts}

BRAND CONTEXT:
- Brand Name: ${brandContext.brandName}
- Mission: ${brandContext.mission}
- Values: ${brandContext.values}
- Tone: ${brandContext.tone}
- Key Messages: ${brandContext.keyMessages}

POSTING DATES (${postingDates.length} dates):
${postingDates.map((date, idx) => `${idx + 1}. ${date.toISOString()}`).join('\n')}

EXISTING POSTS (to avoid conflicts):
${existingPosts.map((post, idx) => `${idx + 1}. ${post.scheduledFor.toISOString()} on ${post.platforms.join(', ')}`).join('\n')}

Create a strategic campaign plan with the following structure:

1. Overall Strategy: A brief description of the campaign strategy and approach.

2. Post Schedule: For each of the ${campaignContext.numberOfPosts} posting dates, provide:
   - Scheduled Date/Time (ISO format)
   - Content Format/Type (e.g., "Educational", "Promotional", "Behind the Scenes", "User Testimonial", "Product Feature", "Industry Insight", "Question/Engagement", "Storytelling", etc.)
   - Platforms (array of platform names: ${campaignContext.platforms.join(', ')})
   - Suggested Time (HH:MM format, consider optimal posting times for each platform)
   - Brief Description (1-2 sentences about what the post should cover)

Return your response as a JSON object with this exact structure:
{
  "strategy": "Overall campaign strategy description...",
  "posts": [
    {
      "scheduledFor": "2024-01-15T09:00:00.000Z",
      "contentFormat": "Educational",
      "platforms": ["x", "linkedin"],
      "suggestedTime": "09:00",
      "description": "Brief description of what this post should cover..."
    },
    ...
  ]
}

IMPORTANT:
- Distribute content formats evenly across the campaign
- Vary posting times based on platform best practices
- Ensure posts align with brand tone and values
- Avoid scheduling conflicts with existing posts
- Consider the campaign theme and purpose for each post
- Make sure each post has at least one platform assigned`;

    // Generate content with Vertex AI
    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.8,
        maxOutputTokens: 8192,
        topP: 0.95,
        topK: 40,
      },
    });

    const response = result.response;
    const generatedText = response.candidates?.[0]?.content?.parts?.[0]?.text || '';
    
    if (!generatedText) {
      throw new Error('No content generated from Gemini');
    }

    const text = generatedText;

    // Parse JSON from response (may have markdown code blocks)
    let planJson: CampaignPlan;
    try {
      // Try to extract JSON from markdown code blocks if present
      const jsonMatch = text.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/) || text.match(/(\{[\s\S]*\})/);
      const jsonString = jsonMatch ? jsonMatch[1] : text;
      planJson = JSON.parse(jsonString);
    } catch {
      console.error('Failed to parse Gemini response:', text);
      // Fallback: create a basic plan structure
      planJson = {
        strategy: 'Strategic campaign plan focusing on engaging the target audience with varied content formats.',
        posts: postingDates.map((date, idx) => ({
          scheduledFor: date.toISOString(),
          contentFormat: ['Educational', 'Promotional', 'Behind the Scenes', 'User Testimonial', 'Industry Insight'][idx % 5],
          platforms: requestedPlatforms || ['x'],
          suggestedTime: '09:00',
          description: `Post ${idx + 1} for ${campaign.name}`,
        })),
        estimatedPosts: postingDates.length,
      };
    }

    // Validate and enhance the plan
    if (!planJson.posts || !Array.isArray(planJson.posts)) {
      planJson.posts = postingDates.map((date, idx) => ({
        scheduledFor: date.toISOString(),
        contentFormat: 'General',
        platforms: requestedPlatforms || ['x'],
        suggestedTime: '09:00',
        description: `Post ${idx + 1}`,
      }));
    }

    // Ensure all posts have required fields
    planJson.posts = planJson.posts.map((post, idx) => ({
      scheduledFor: post.scheduledFor || postingDates[idx]?.toISOString() || new Date().toISOString(),
      contentFormat: post.contentFormat || 'General',
      platforms: Array.isArray(post.platforms) && post.platforms.length > 0 
        ? post.platforms 
        : requestedPlatforms || ['x'],
      suggestedTime: post.suggestedTime || '09:00',
      description: post.description || `Post ${idx + 1}`,
    }));

    planJson.estimatedPosts = planJson.posts.length;
    planJson.strategy = planJson.strategy || 'Strategic campaign plan focusing on engaging the target audience.';

    // Save plan to Firestore
    await adminDb.collection('campaign_plans').doc(campaignId).set({
      campaignId,
      workspaceId,
      userId,
      plan: planJson,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    return NextResponse.json({
      success: true,
      plan: planJson,
    });
  } catch (error) {
    console.error('Error generating campaign plan:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to generate campaign plan' },
      { status: 500 }
    );
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const campaignId = params.campaignId;

    const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
    
    if (!planDoc.exists) {
      return NextResponse.json(
        { error: 'Campaign plan not found' },
        { status: 404 }
      );
    }

    const planData = planDoc.data();
    return NextResponse.json({
      success: true,
      plan: planData?.plan,
      createdAt: planData?.createdAt?.toDate ? planData.createdAt.toDate().toISOString() : planData?.createdAt,
      updatedAt: planData?.updatedAt?.toDate ? planData.updatedAt.toDate().toISOString() : planData?.updatedAt,
    });
  } catch (error) {
    console.error('Error fetching campaign plan:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch campaign plan' },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const body = await request.json();
    const { plan } = body;
    const campaignId = params.campaignId;

    if (!plan) {
      return NextResponse.json(
        { error: 'Plan data is required' },
        { status: 400 }
      );
    }

    await adminDb.collection('campaign_plans').doc(campaignId).set({
      plan,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    return NextResponse.json({
      success: true,
      plan,
    });
  } catch (error) {
    console.error('Error updating campaign plan:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update campaign plan' },
      { status: 500 }
    );
  }
}

