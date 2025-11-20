import { NextRequest, NextResponse } from 'next/server';
import { VertexAI } from '@google-cloud/vertexai';
import { getAdminDb } from '@/lib/firebase-admin';
import { BrandDNA } from '@/types/database';

const adminDb = getAdminDb();

/**
 * Format business context data for prompt from BrandDNA structure
 */
function formatBusinessContextForPrompt(brandDna: BrandDNA): string {
  const parts: string[] = []
  const brandIdentity = brandDna.brandIdentity

  if (!brandIdentity) return ''

  // Products & Services
  if (brandIdentity.products && brandIdentity.products.length > 0) {
    const productsList = brandIdentity.products.map((p, idx) => {
      const features = Array.isArray(p.keyFeatures) ? p.keyFeatures.join(', ') : p.keyFeatures || ''
      const benefits = Array.isArray(p.benefits) ? p.benefits.join(', ') : p.benefits || ''
      return `${idx + 1}. ${p.name}: ${p.description}${features ? ` | Features: ${features}` : ''}${benefits ? ` | Benefits: ${benefits}` : ''}${p.pricing ? ` | Pricing: ${p.pricing}` : ''}`
    }).join('\n')
    parts.push(`PRODUCTS/SERVICES:\n${productsList}`)
  }

  // Case Studies
  if (brandIdentity.caseStudies && brandIdentity.caseStudies.length > 0) {
    const caseStudiesList = brandIdentity.caseStudies.map((cs, idx) => {
      return `${idx + 1}. ${cs.customerName} (${cs.industry}): Problem - ${cs.problem} | Solution - ${cs.solution} | Results - ${cs.results}`
    }).join('\n')
    parts.push(`CUSTOMER SUCCESS STORIES:\n${caseStudiesList}`)
  }

  // Metrics
  if (brandIdentity.metrics && brandIdentity.metrics.length > 0) {
    const metricsList = brandIdentity.metrics.map(m => m.description).join(', ')
    parts.push(`KEY METRICS: ${metricsList}`)
  }

  // Recent News
  if (brandIdentity.recentNews && brandIdentity.recentNews.length > 0) {
    const newsList = brandIdentity.recentNews.map((n, idx) => {
      return `${idx + 1}. [${n.date}] ${n.headline}: ${n.details}`
    }).join('\n')
    parts.push(`RECENT NEWS & MILESTONES:\n${newsList}`)
  }

  // Content Assets
  if (brandIdentity.contentAssets && brandIdentity.contentAssets.length > 0) {
    const assetsList = brandIdentity.contentAssets.map((a, idx) => {
      return `${idx + 1}. [${a.type.toUpperCase()}] ${a.title}: ${a.summary}${a.url ? ` | URL: ${a.url}` : ''}`
    }).join('\n')
    parts.push(`CONTENT ASSETS TO REFERENCE:\n${assetsList}`)
  }

  return parts.length > 0 ? parts.join('\n\n') : ''
}

/**
 * Format target audience data for prompt from BrandDNA structure
 */
function formatTargetAudienceForPrompt(brandDna: BrandDNA, fallbackAudience?: string): string {
  // Use targetAudience block from BrandDNA
  if (brandDna.targetAudience) {
    const fields = brandDna.targetAudience;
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
      targetAudience,
      contentTheme,
      postStructure,
      primaryPurpose,
      toneOfVoice,
      length,
      includeHashtags
    } = body;

    console.log('Gemini API Request:', { 
      workspaceId, 
      brandName,
      postStructure,
      theme: contentTheme,
      primaryPurpose,
      toneOfVoice,
      length,
      targetAudience
    });

    if (!workspaceId || !brandName) {
      return NextResponse.json(
        { error: 'workspaceId and brandName are required' },
        { status: 400 }
      );
    }

    // Fetch brand DNA from Firestore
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
    
    // Validate brand name matches
    if (brandDna.brandIdentity?.brandName !== brandName) {
      return NextResponse.json(
        { error: 'Brand name mismatch' },
        { status: 404 }
      );
    }

    // Select variety parameters randomly for content diversity
    const randomIndex = Math.floor(Math.random() * CONTENT_ANGLES.length);
    const contentAngle = CONTENT_ANGLES[randomIndex];
    const hookStyle = HOOK_STYLES[randomIndex];

    // Format business context
    const businessContext = formatBusinessContextForPrompt(brandDna)

    // Build the prompt with brand context and variety instructions
    const prompt = `You are a social media content creator. Generate a unique social media post based on the following:

BRAND PROFILE:
- Brand Name: ${brandDna.brandIdentity?.brandName || 'N/A'}
- Tagline: ${brandDna.brandIdentity?.tagline || 'N/A'}
- Mission: ${brandDna.brandIdentity?.mission || 'N/A'}
- Industry: ${brandDna.brandIdentity?.industry || 'N/A'}
- Tone of Voice: ${Array.isArray(brandDna.contentGuidelines?.toneOfVoice) ? brandDna.contentGuidelines.toneOfVoice.join(', ') : (brandDna.contentGuidelines?.toneOfVoice || 'Professional')}
- Values: ${Array.isArray(brandDna.brandIdentity?.values) ? brandDna.brandIdentity.values.join(', ') : (brandDna.brandIdentity?.values || 'N/A')}
- Target Audience: ${formatTargetAudienceForPrompt(brandDna, targetAudience)}
- Key Messages: ${brandDna.contentGuidelines?.keyMessages || 'N/A'}
- Content Themes: ${brandDna.contentGuidelines?.contentThemes || contentTheme || 'N/A'}
- Competitive Differentiators: ${brandDna.brandIdentity?.competitiveDifferentiators || 'N/A'}
${brandDna.contentGuidelines?.doNotMention ? `- DO NOT MENTION: ${brandDna.contentGuidelines.doNotMention}` : ''}
${brandDna.brandIdentity?.website ? `- Website: ${brandDna.brandIdentity.website}` : ''}

${businessContext ? `BUSINESS CONTEXT (USE THIS REAL DATA TO GROUND YOUR CONTENT - REFERENCE SPECIFIC PRODUCTS, CUSTOMERS, METRICS, AND NEWS):\n${businessContext}\n` : ''}

CAMPAIGN:
- Name: ${campaign?.name || 'General Content'}
- Description: ${campaign?.description || 'N/A'}
- Target Audience: ${targetAudience || 'N/A'}
- Theme: ${contentTheme || 'N/A'}

POST REQUIREMENTS:
${postStructure && postStructure.trim() ? `- Post Structure: ${postStructure} (follow this structure exactly)` : `- Content Angle: ${contentAngle}`}
${postStructure && postStructure.trim() ? `- Hook Style: Use a hook that matches the ${postStructure} structure` : `- Hook Style: ${hookStyle}`}
${primaryPurpose && primaryPurpose.trim() ? `- Primary Purpose: ${primaryPurpose} (this post should ${primaryPurpose.toLowerCase()} the audience)` : ''}
${toneOfVoice && toneOfVoice.trim() ? `- Tone of Voice: ${toneOfVoice} (use this specific tone throughout)` : `- Match the brand's tone (${Array.isArray(brandDna.contentGuidelines?.toneOfVoice) ? brandDna.contentGuidelines.toneOfVoice.join(', ') : (brandDna.contentGuidelines?.toneOfVoice || 'Professional')})`}
${length && length.trim() ? `- Length: ${length} (strictly adhere to this length requirement)` : '- Keep it concise and engaging (ideal for social media)'}
${contentTheme && contentTheme.trim() ? `- Content Theme: ${contentTheme} (focus on this theme)` : ''}
- Make this post UNIQUE and DIFFERENT from others in the campaign
- Match the brand's values (${Array.isArray(brandDna.brandIdentity?.values) ? brandDna.brandIdentity.values.join(', ') : (brandDna.brandIdentity?.values || 'N/A')})
${businessContext ? '- CRITICAL: Use REAL data from the Business Context section above. Reference specific products, customer stories, metrics, or news when relevant. DO NOT make up or fabricate information.' : ''}
${includeHashtags === 'never' ? '- DO NOT include any hashtags in this post' : includeHashtags === 'always' ? '- MUST include relevant hashtags at the end of the post' : '- Include relevant hashtags if appropriate'}
- IMPORTANT: Write a COMPLETE, FINISHED post - do not cut off mid-sentence
- Complete all thoughts and ideas - never truncate the message
- Write a full, coherent post from start to finish
- DO NOT include explanations, preambles, or meta-commentary
- DO NOT include placeholder links like "[Link to...]"
- CRITICAL: DO NOT use any markdown formatting (no **bold**, *italic*, __underline__, etc.)
- Social media platforms do not support rich text formatting - use plain text only
- If you want to emphasize text, use capitalization, spacing, or punctuation instead of markdown
- Return ONLY the complete post text in plain text format, ready to publish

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

