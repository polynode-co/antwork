import { NextRequest, NextResponse } from 'next/server';
import { VertexAI } from '@google-cloud/vertexai';
import { getAdminDb } from '@/lib/firebase-admin';
import { BrandProfile } from '@/types/database';

const adminDb = getAdminDb();

/**
 * Format target audience data for prompt - handles both new individual fields and old JSON string format
 */
function formatTargetAudienceForPrompt(brandProfile: BrandProfile, fallbackAudience?: string): string {
  // Prefer new individual fields format
  if (brandProfile.targetAudienceFields) {
    const fields = brandProfile.targetAudienceFields;
    const parts: string[] = [];
    
    // Demographics
    if (fields.ageRange && fields.ageRange.length > 0) {
      parts.push(`Age: ${fields.ageRange.join(', ')}`);
    }
    if (fields.gender) {
      parts.push(`Gender: ${fields.gender}`);
    }
    if (fields.location && fields.location.length > 0) {
      parts.push(`Location: ${fields.location.join(', ')}`);
    }
    if (fields.incomeLevel) {
      parts.push(`Income: ${fields.incomeLevel}`);
    }
    if (fields.businessType) {
      parts.push(`Business Type: ${fields.businessType}`);
    }
    
    // Psychographics
    if (fields.interests && fields.interests.length > 0) {
      parts.push(`Interests: ${fields.interests.join(', ')}`);
    }
    if (fields.lifestyle && fields.lifestyle.length > 0) {
      parts.push(`Lifestyle: ${fields.lifestyle.join(', ')}`);
    }
    
    // Pain Points & Goals
    if (fields.painPoints) {
      parts.push(`Pain Points: ${fields.painPoints}`);
    }
    if (fields.goals) {
      parts.push(`Goals: ${fields.goals}`);
    }
    
    // Behavior
    if (fields.buyingMotivations && fields.buyingMotivations.length > 0) {
      parts.push(`Buying Motivations: ${fields.buyingMotivations.join(', ')}`);
    }
    if (fields.decisionStyle && fields.decisionStyle.length > 0) {
      parts.push(`Decision Style: ${fields.decisionStyle.join(', ')}`);
    }
    
    // Digital Behavior
    if (fields.favoritePlatforms && fields.favoritePlatforms.length > 0) {
      parts.push(`Platforms: ${fields.favoritePlatforms.join(', ')}`);
    }
    if (fields.influencers) {
      parts.push(`Influencers: ${fields.influencers}`);
    }
    
    // Brand Relationship
    if (fields.brandPerception && fields.brandPerception.length > 0) {
      parts.push(`Brand Perception: ${fields.brandPerception.join(', ')}`);
    }
    
    return parts.length > 0 ? parts.join('; ') : (fallbackAudience || 'general audience');
  }
  
  return fallbackAudience || 'general audience';
}

// Initialize Vertex AI
const PROJECT_ID = 'antwork-app-dev-01';
const LOCATION = 'europe-west1';

const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: LOCATION,
});

// Content angles for variety
const CONTENT_ANGLES = [
  'problem-solution focus',
  'benefit and value proposition',
  'social proof and credibility',
  'urgency and FOMO',
  'curiosity and intrigue',
  'educational insight',
  'story-driven narrative',
  'question-based engagement',
];

const HOOK_STYLES = [
  'Ask a provocative question',
  'Share a surprising statistic or fact',
  'Tell a relatable mini-story',
  'State a bold contrarian claim',
  'Create urgency with time-sensitivity',
  'Spark curiosity with an incomplete thought',
  'Use a direct call-out to the audience',
  'Start with an emoji and energy',
];

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { 
      workspaceId, 
      brandName, 
      campaign, 
      postNumber = 1, 
      totalPosts = 1,
      targetAudience,
      contentTheme 
    } = body;

    console.log('Gemini API Request:', { workspaceId, brandName, postNumber, totalPosts });

    if (!workspaceId || !brandName) {
      return NextResponse.json(
        { error: 'workspaceId and brandName are required' },
        { status: 400 }
      );
    }

    // Fetch brand profile from Firestore
    const brandProfileQuery = await adminDb
      .collection('brand_profiles')
      .where('workspaceId', '==', workspaceId)
      .where('brandName', '==', brandName)
      .limit(1)
      .get();

    if (brandProfileQuery.empty) {
      return NextResponse.json(
        { error: 'Brand profile not found' },
        { status: 404 }
      );
    }

    const brandProfile = brandProfileQuery.docs[0].data() as BrandProfile;

    // Select variety parameters based on post number
    const contentAngle = CONTENT_ANGLES[postNumber % CONTENT_ANGLES.length];
    const hookStyle = HOOK_STYLES[postNumber % HOOK_STYLES.length];

    // Build the prompt with brand context and variety instructions
    const prompt = `You are a social media content creator. Generate a unique social media post based on the following:

BRAND PROFILE:
- Brand Name: ${brandProfile.brandName}
- Tagline: ${brandProfile.tagline || 'N/A'}
- Mission: ${brandProfile.mission || 'N/A'}
- Industry: ${brandProfile.industry || 'N/A'}
- Tone of Voice: ${brandProfile.toneOfVoice || 'Professional'}
- Brand Personality: ${brandProfile.brandPersonality || 'N/A'}
- Values: ${brandProfile.values || 'N/A'}
- Target Audience: ${formatTargetAudienceForPrompt(brandProfile, targetAudience)}
- Key Messages: ${brandProfile.keyMessages || 'N/A'}
- Content Themes: ${brandProfile.contentThemes || contentTheme || 'N/A'}
- Competitive Differentiators: ${brandProfile.competitiveDifferentiators || 'N/A'}
${brandProfile.doNotMention ? `- DO NOT MENTION: ${brandProfile.doNotMention}` : ''}
${brandProfile.website ? `- Website: ${brandProfile.website}` : ''}

CAMPAIGN:
- Name: ${campaign?.name || 'General Content'}
- Description: ${campaign?.description || 'N/A'}
- Target Audience: ${targetAudience || 'N/A'}
- Theme: ${contentTheme || 'N/A'}

POST REQUIREMENTS:
- This is post ${postNumber} of ${totalPosts} in the series
- Content Angle: ${contentAngle}
- Hook Style: ${hookStyle}
- Make this post UNIQUE and DIFFERENT from others in the campaign
- Match the brand's tone (${brandProfile.toneOfVoice}) and personality (${brandProfile.brandPersonality})
- Keep it concise and engaging (ideal for social media)
- Include relevant hashtags if appropriate
- IMPORTANT: Write a COMPLETE, FINISHED post - do not cut off mid-sentence
- Complete all thoughts and ideas - never truncate the message
- Write a full, coherent post from start to finish
- DO NOT include explanations, preambles, or meta-commentary
- DO NOT include placeholder links like "[Link to...]"
- Return ONLY the complete post text, ready to publish

Generate the COMPLETE social media post:`;

    // Initialize Gemini model
    const model = vertexAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
    });

    // Generate content with variety
    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.9, // Higher temperature for more creativity and variety
        maxOutputTokens: 8192, // Allow for complete posts (4 chars per token = ~32,000 chars max)
        topP: 0.95,
        topK: 40,
      },
    });

    const response = result.response;
    const generatedText = response.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const finishReason = response.candidates?.[0]?.finishReason;

    if (!generatedText) {
      throw new Error('No content generated from Gemini');
    }

    // Extract token usage from the response
    const usageMetadata = response.usageMetadata;
    const promptTokens = usageMetadata?.promptTokenCount || 0;
    const outputTokens = usageMetadata?.candidatesTokenCount || 0;
    const totalTokens = usageMetadata?.totalTokenCount || promptTokens + outputTokens;

    // Calculate AI credits used
    const { calculateCreditsFromTokens } = await import('@/lib/ai-credits');
    const creditsUsed = calculateCreditsFromTokens(promptTokens, outputTokens);

    // Check if response was truncated
    if (finishReason === 'MAX_TOKENS') {
      console.warn(`⚠️ Response truncated! Generated ${generatedText.length} chars. Consider increasing maxOutputTokens.`);
    }

    console.log('Gemini Response:', generatedText.substring(0, 100) + '...');
    console.log('Token Usage:', {
      promptTokens,
      outputTokens,
      totalTokens,
      creditsUsed,
      finishReason
    });

    return NextResponse.json({
      success: true,
      content: generatedText.trim(),
      postNumber,
      contentAngle,
      hookStyle,
      tokenUsage: {
        promptTokens,
        outputTokens,
        totalTokens,
        creditsUsed,
      },
    });

  } catch (error) {
    console.error('Gemini API Error:', error);
    return NextResponse.json({
      error: 'Failed to generate content',
      details: error instanceof Error ? error.message : String(error),
    }, { status: 500 });
  }
}

