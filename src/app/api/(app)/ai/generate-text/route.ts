import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { BrandDNA, KnowledgeBase } from '@/types/database';
import { VertexAI } from '@google-cloud/vertexai';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { checkAICredits } from '@/lib/quota-helpers';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { retryWithBackoff } from '@/lib/utils/retry';
import { textGenerationLimiter } from '@/lib/utils/rate-limiter';
import { getLocaleFromRequest, getTranslatedError } from '@/lib/api-i18n';

const adminDb = getAdminDb();

// Initialize Vertex AI
// Use global endpoint as recommended by Google to reduce 429 errors
// See: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/provisioned-throughput/error-code-429
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';

const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: 'global',
  apiEndpoint: 'aiplatform.googleapis.com',
});

/**
 * Validate Brand DNA completeness
 * Returns null if valid, error message if invalid
 */
function validateBrandDNA(brandDna: BrandDNA): string | null {
  const missing: string[] = [];
  
  // Check brand identity
  if (!brandDna.brandIdentity?.brandName) {
    missing.push('Brand Name');
  }
  if (!brandDna.brandIdentity?.mission && (!brandDna.brandIdentity?.values || brandDna.brandIdentity.values.length === 0)) {
    missing.push('Mission or Values');
  }
  
  // Check target audience
  if (!brandDna.targetAudience?.targetAudience || brandDna.targetAudience.targetAudience.trim() === '') {
    missing.push('Target Audience Description');
  }
  
  // Check content guidelines
  if (!brandDna.contentGuidelines?.keyMessages && (!brandDna.contentGuidelines?.toneOfVoice || brandDna.contentGuidelines.toneOfVoice.length === 0)) {
    missing.push('Key Messages or Tone of Voice');
  }
  
  if (missing.length > 0) {
    return `Brand DNA incomplete. Please complete the following fields: ${missing.join(', ')}`;
  }
  
  return null;
}

/**
 * Validate Knowledge Base completeness
 * Returns completeness info
 */
function validateKnowledgeBase(knowledgeBase: KnowledgeBase | null): {
  hasData: boolean;
  completeness: {
    products: number;
    caseStudies: number;
    metrics: number;
    news: number;
    contentAssets: number;
  };
  isEmpty: boolean;
} {
  if (!knowledgeBase) {
    return {
      hasData: false,
      completeness: { products: 0, caseStudies: 0, metrics: 0, news: 0, contentAssets: 0 },
      isEmpty: true
    };
  }
  
  const products = knowledgeBase.products?.length || 0;
  const caseStudies = knowledgeBase.caseStudies?.length || 0;
  const metrics = knowledgeBase.metrics?.length || 0;
  const news = knowledgeBase.recentNews?.length || 0;
  const contentAssets = knowledgeBase.contentAssets?.length || 0;
  
  const hasData = products > 0 || caseStudies > 0 || metrics > 0 || news > 0 || contentAssets > 0;
  
  return {
    hasData,
    completeness: { products, caseStudies, metrics, news, contentAssets },
    isEmpty: !hasData
  };
}

/**
 * Format business context data for prompt from KnowledgeBase structure
 * Enhanced with completeness indicators and empty state messaging
 */
function formatBusinessContextForPrompt(knowledgeBase: KnowledgeBase | null): string {
  const parts: string[] = [];
  
  if (!knowledgeBase) {
    return 'BUSINESS CONTEXT / KNOWLEDGE BASE: NO DATA AVAILABLE - Do not reference any products, customers, metrics, or news.';
  }
  
  const kbValidation = validateKnowledgeBase(knowledgeBase);
  
  if (kbValidation.isEmpty) {
    return 'BUSINESS CONTEXT / KNOWLEDGE BASE: NO DATA AVAILABLE - Do not reference any products, customers, metrics, or news.';
  }
  
  // Add completeness header
  const completenessParts: string[] = [];
  if (kbValidation.completeness.products > 0) completenessParts.push(`${kbValidation.completeness.products} product(s)`);
  if (kbValidation.completeness.caseStudies > 0) completenessParts.push(`${kbValidation.completeness.caseStudies} case study/studies`);
  if (kbValidation.completeness.metrics > 0) completenessParts.push(`${kbValidation.completeness.metrics} metric(s)`);
  if (kbValidation.completeness.news > 0) completenessParts.push(`${kbValidation.completeness.news} news item(s)`);
  if (kbValidation.completeness.contentAssets > 0) completenessParts.push(`${kbValidation.completeness.contentAssets} content asset(s)`);
  
  parts.push(`=== BUSINESS CONTEXT / KNOWLEDGE BASE (REQUIRED WHEN AVAILABLE - USE ONLY THESE VALUES) ===`);
  parts.push(`Available: ${completenessParts.join(', ')}`);
  parts.push('');

  // Products & Services
  if (knowledgeBase.products && knowledgeBase.products.length > 0) {
    const productsList = knowledgeBase.products.map((p, idx) => {
      const features = Array.isArray(p.keyFeatures) ? p.keyFeatures.join(', ') : p.keyFeatures || '';
      const benefits = Array.isArray(p.benefits) ? p.benefits.join(', ') : p.benefits || '';
      return `${idx + 1}. ${p.name}: ${p.description}${features ? ` | Features: ${features}` : ''}${benefits ? ` | Benefits: ${benefits}` : ''}${p.pricing ? ` | Pricing: ${p.pricing}` : ''}`;
    }).join('\n');
    parts.push(`PRODUCTS/SERVICES:\n${productsList}`);
  } else {
    parts.push('PRODUCTS/SERVICES: NO PRODUCTS AVAILABLE - Do not reference products.');
  }

  // Case Studies
  if (knowledgeBase.caseStudies && knowledgeBase.caseStudies.length > 0) {
    const caseStudiesList = knowledgeBase.caseStudies.map((cs, idx) => {
      return `${idx + 1}. ${cs.customerName} (${cs.industry}): Problem - ${cs.problem} | Solution - ${cs.solution} | Results - ${cs.results}`;
    }).join('\n');
    parts.push(`\nCUSTOMER SUCCESS STORIES:\n${caseStudiesList}`);
  } else {
    parts.push('\nCUSTOMER SUCCESS STORIES: NO CASE STUDIES AVAILABLE - Do not reference customers or case studies.');
  }

  // Metrics
  if (knowledgeBase.metrics && knowledgeBase.metrics.length > 0) {
    const metricsList = knowledgeBase.metrics.map(m => m.description).join(', ');
    parts.push(`\nKEY METRICS: ${metricsList}`);
  } else {
    parts.push('\nKEY METRICS: NO METRICS AVAILABLE - Do not reference metrics or statistics.');
  }

  // Recent News
  if (knowledgeBase.recentNews && knowledgeBase.recentNews.length > 0) {
    const newsList = knowledgeBase.recentNews.map((n, idx) => {
      return `${idx + 1}. [${n.date}] ${n.headline}: ${n.details}`;
    }).join('\n');
    parts.push(`\nRECENT NEWS & MILESTONES:\n${newsList}`);
  } else {
    parts.push('\nRECENT NEWS & MILESTONES: NO NEWS AVAILABLE - Do not reference recent news or announcements.');
  }

  // Content Assets
  if (knowledgeBase.contentAssets && knowledgeBase.contentAssets.length > 0) {
    const assetsList = knowledgeBase.contentAssets.map((a, idx) => {
      return `${idx + 1}. [${a.type.toUpperCase()}] ${a.title}: ${a.summary}${a.url ? ` | URL: ${a.url}` : ''}`;
    }).join('\n');
    parts.push(`\nCONTENT ASSETS TO REFERENCE:\n${assetsList}`);
  } else {
    parts.push('\nCONTENT ASSETS: NO CONTENT ASSETS AVAILABLE - Do not reference blog posts, videos, or other content assets.');
  }

  return parts.join('\n');
}

/**
 * Format previously generated posts for prompt to ensure uniqueness
 * Optimized to be concise to save tokens while maintaining uniqueness guidance
 */
function formatPreviouslyGeneratedPosts(
  previouslyGeneratedPosts?: Array<{
    content: string;
    theme?: string;
    primaryPurpose?: string;
    postStructure?: string;
    toneOfVoice?: string;
    targetAudience?: string;
    length?: string;
  }>
): string {
  if (!previouslyGeneratedPosts || previouslyGeneratedPosts.length === 0) {
    return '';
  }

  // Limit to last 5 posts to save tokens while still ensuring uniqueness
  const recentPosts = previouslyGeneratedPosts.slice(0, 5);
  
  const parts: string[] = [];
  parts.push('\n=== PREVIOUSLY GENERATED POSTS (AVOID REPETITION) ===');
  parts.push(`Already generated ${recentPosts.length} post(s). REQUIREMENTS:`);
  parts.push('- Use DIFFERENT products/customers/metrics/news from Knowledge Base');
  parts.push('- Use DIFFERENT angles and approaches');
  parts.push('- Vary hooks, storytelling, and CTAs');
  parts.push('- Do NOT repeat phrases or messaging patterns');
  parts.push('\nPrevious posts (content previews):');
  
  recentPosts.forEach((post, idx) => {
    // Truncate content to 200 chars to save tokens while showing enough context
    const contentPreview = post.content.substring(0, 200).trim();
    parts.push(`${idx + 1}. [${post.theme || 'N/A'}] ${contentPreview}${post.content.length > 200 ? '...' : ''}`);
  });
  
  parts.push('\nCRITICAL: Your new post must be UNIQUE. Use different data points and angles.');
  
  return parts.join('\n');
}

export async function POST(request: NextRequest) {
  try {
    // Check if this is an internal server-to-server call
    // Internal calls can pass userId in X-Internal-User-Id header
    const internalUserId = request.headers.get('X-Internal-User-Id');
    let userId: string;

    if (internalUserId) {
      // Internal server call - use provided userId
      userId = internalUserId;
    } else {
      // External client call - verify authentication
      const authResult = await verifyAuthOrRespond(request);
      if (authResult instanceof NextResponse) {
        return authResult; // Return error response
      }
      userId = authResult.userId;
    }

    const body = await request.json();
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
      includeHashtags,
      existingContent,
      refinementPrompt,
      userPrompt, // User's direct prompt - takes highest priority
      previouslyGeneratedPosts, // Previously generated posts for uniqueness
      language, // Language code for content generation (e.g., 'en', 'es', 'fr')
    } = body;

    // Extract locale from request
    const locale = getLocaleFromRequest(request)
    
    // Validate required fields
    if (!workspaceId || !brandName) {
      return NextResponse.json(
        { error: getTranslatedError(locale, 'missing_fields') + ': workspaceId and brandName are required' },
        { status: 400 }
      );
    }

    // Fetch brand DNA
    const brandDnaQuery = await adminDb
      .collection('brand_dna')
      .where('workspaceId', '==', workspaceId)
      .limit(1)
      .get();

    if (brandDnaQuery.empty) {
      return NextResponse.json(
        { error: getTranslatedError(locale, 'brand_dna_not_found') },
        { status: 404 }
      );
    }

    const brandDna = brandDnaQuery.docs[0].data() as BrandDNA;

    // Validate Brand DNA completeness
    const brandDnaValidationError = validateBrandDNA(brandDna);
    if (brandDnaValidationError) {
      const locale = getLocaleFromRequest(request)
      return NextResponse.json(
        { error: getTranslatedError(locale, 'invalid_request', brandDnaValidationError) },
        { status: 400 }
      );
    }

    // Load knowledge base
    let knowledgeBase: KnowledgeBase | null = null;
    try {
      const kbDoc = await adminDb
        .collection('knowledge_base')
        .doc(workspaceId)
        .get();
      
      if (kbDoc.exists) {
        knowledgeBase = kbDoc.data() as KnowledgeBase;
      }
    } catch (error) {
      console.warn('[Post Generate] Failed to load knowledge base:', error);
    }

    // Check AI credits before generation
    try {
      await checkAICredits(userId, 1); // Estimate 1 credit for text generation
    } catch (error) {
      return NextResponse.json(
        { 
          error: error instanceof Error ? error.message : 'Insufficient AI credits',
        },
        { status: 403 }
      );
    }

    // Build enhanced brand context with all Brand DNA fields
    const brandContext = {
      brandName: brandDna.brandIdentity?.brandName || brandName,
      mission: brandDna.brandIdentity?.mission || '',
      values: Array.isArray(brandDna.brandIdentity?.values)
        ? brandDna.brandIdentity.values.join(', ')
        : brandDna.brandIdentity?.values || '',
      tone: brandDna.brandIdentity?.tone || '',
      energy: brandDna.brandIdentity?.energy || '',
      tagline: brandDna.brandIdentity?.tagline || '',
      industry: brandDna.brandIdentity?.industry || '',
      competitiveDifferentiators: brandDna.brandIdentity?.competitiveDifferentiators || '',
      keyMessages: brandDna.contentGuidelines?.keyMessages || '',
    };

    // Build enhanced target audience context with psychographics
    const targetAudienceContext = {
      description: brandDna.targetAudience?.targetAudience || targetAudience || '',
      demographics: {
        ageRange: Array.isArray(brandDna.targetAudience?.ageRange) 
          ? brandDna.targetAudience.ageRange.join(', ') 
          : brandDna.targetAudience?.ageRange || '',
        gender: brandDna.targetAudience?.gender || '',
        location: Array.isArray(brandDna.targetAudience?.location) 
          ? brandDna.targetAudience.location.join(', ') 
          : brandDna.targetAudience?.location || '',
        incomeLevel: brandDna.targetAudience?.incomeLevel || '',
        businessType: brandDna.targetAudience?.businessType || '',
      },
      psychographics: {
        painPoints: brandDna.targetAudience?.painPoints || '',
        goals: brandDna.targetAudience?.goals || '',
        interests: Array.isArray(brandDna.targetAudience?.interests) 
          ? brandDna.targetAudience.interests.join(', ') 
          : brandDna.targetAudience?.interests || '',
        lifestyle: Array.isArray(brandDna.targetAudience?.lifestyle) 
          ? brandDna.targetAudience.lifestyle.join(', ') 
          : brandDna.targetAudience?.lifestyle || '',
        buyingMotivations: Array.isArray(brandDna.targetAudience?.buyingMotivations) 
          ? brandDna.targetAudience.buyingMotivations.join(', ') 
          : brandDna.targetAudience?.buyingMotivations || '',
        decisionStyle: Array.isArray(brandDna.targetAudience?.decisionStyle) 
          ? brandDna.targetAudience.decisionStyle.join(', ') 
          : brandDna.targetAudience?.decisionStyle || '',
        brandPerception: Array.isArray(brandDna.targetAudience?.brandPerception) 
          ? brandDna.targetAudience.brandPerception.join(', ') 
          : brandDna.targetAudience?.brandPerception || '',
        influencers: brandDna.targetAudience?.influencers || '',
      }
    };

    const businessContext = formatBusinessContextForPrompt(knowledgeBase);
    const previouslyGeneratedContext = formatPreviouslyGeneratedPosts(previouslyGeneratedPosts);

    // Determine content length guidance
    let lengthGuidance = '';
    if (length) {
      if (length.includes('Very Short')) {
        lengthGuidance = '1-2 sentences, very concise';
      } else if (length.includes('Short')) {
        lengthGuidance = '2-3 sentences, concise';
      } else if (length.includes('Medium')) {
        lengthGuidance = '1-2 paragraphs, moderate length';
      } else if (length.includes('Long')) {
        lengthGuidance = '3+ paragraphs, detailed';
      }
    }

    // Build generation prompt
    let prompt = '';
    
    // User prompt takes absolute highest priority - always use userPrompt if provided, otherwise fallback to campaign.description for new generation only
    const primaryUserRequest = userPrompt || (campaign?.description && !refinementPrompt && !existingContent ? campaign.description : null);
    
    if (refinementPrompt && existingContent) {
      // Refinement mode
      // User prompt takes precedence over refinement prompt if provided
      
      prompt = `You are refining an existing social media post for ${brandContext.brandName}.

CRITICAL RULE: You MUST ONLY use information provided in the sections below. DO NOT invent, fabricate, or make up ANY information including: brand values, target audience characteristics, products, customers, metrics, news, or content themes.

CRITICAL: Brand DNA and Knowledge Base are EQUALLY IMPORTANT primary sources. You must use BOTH when available. Do not prioritize one over the other or ignore either source.

${primaryUserRequest ? `USER REQUEST (HIGHEST PRIORITY - FOLLOW THIS EXACTLY):
${primaryUserRequest}

` : ''}EXISTING POST:
${existingContent}

${primaryUserRequest ? '' : `REFINEMENT REQUEST:
${refinementPrompt}

`}=== BRAND IDENTITY (REQUIRED - USE ONLY THESE VALUES) ===
- Brand Name: ${brandContext.brandName}
${brandContext.mission ? `- Mission: ${brandContext.mission}` : ''}
${brandContext.values ? `- Values: ${brandContext.values}` : ''}
${brandContext.tone ? `- Tone: ${brandContext.tone}` : ''}
${brandContext.energy ? `- Energy: ${brandContext.energy}` : ''}
${brandContext.tagline ? `- Tagline: ${brandContext.tagline}` : ''}
${brandContext.industry ? `- Industry: ${brandContext.industry}` : ''}
${brandContext.competitiveDifferentiators ? `- Competitive Differentiators: ${brandContext.competitiveDifferentiators}` : ''}
${brandContext.keyMessages ? `- Key Messages: ${brandContext.keyMessages}` : ''}

CRITICAL: You MUST use ONLY the brand identity provided above. DO NOT invent or modify these values.

=== TARGET AUDIENCE (REQUIRED - USE ONLY THIS DESCRIPTION AND CHARACTERISTICS) ===
- Description: ${targetAudienceContext.description || targetAudience || 'Not provided'}
${targetAudienceContext.demographics.ageRange ? `- Age Range: ${targetAudienceContext.demographics.ageRange}` : ''}
${targetAudienceContext.demographics.gender ? `- Gender: ${targetAudienceContext.demographics.gender}` : ''}
${targetAudienceContext.demographics.location ? `- Location: ${targetAudienceContext.demographics.location}` : ''}
${targetAudienceContext.demographics.incomeLevel ? `- Income Level: ${targetAudienceContext.demographics.incomeLevel}` : ''}
${targetAudienceContext.demographics.businessType ? `- Business Type: ${targetAudienceContext.demographics.businessType}` : ''}

Psychographics (USE ONLY THESE - DO NOT INVENT):
${targetAudienceContext.psychographics.painPoints ? `- Pain Points: ${targetAudienceContext.psychographics.painPoints}` : '- Pain Points: Not provided - Do not invent pain points'}
${targetAudienceContext.psychographics.goals ? `- Goals: ${targetAudienceContext.psychographics.goals}` : '- Goals: Not provided - Do not invent goals'}
${targetAudienceContext.psychographics.interests ? `- Interests: ${targetAudienceContext.psychographics.interests}` : '- Interests: Not provided - Do not invent interests'}
${targetAudienceContext.psychographics.lifestyle ? `- Lifestyle: ${targetAudienceContext.psychographics.lifestyle}` : '- Lifestyle: Not provided - Do not invent lifestyle characteristics'}
${targetAudienceContext.psychographics.buyingMotivations ? `- Buying Motivations: ${targetAudienceContext.psychographics.buyingMotivations}` : '- Buying Motivations: Not provided - Do not invent buying motivations'}
${targetAudienceContext.psychographics.decisionStyle ? `- Decision Style: ${targetAudienceContext.psychographics.decisionStyle}` : '- Decision Style: Not provided - Do not invent decision styles'}
${targetAudienceContext.psychographics.brandPerception ? `- Brand Perception: ${targetAudienceContext.psychographics.brandPerception}` : '- Brand Perception: Not provided - Do not invent brand perceptions'}
${targetAudienceContext.psychographics.influencers ? `- Influencers: ${targetAudienceContext.psychographics.influencers}` : ''}

CRITICAL: Use ONLY the target audience description and characteristics provided above. Do NOT invent demographics, pain points, goals, interests, lifestyle, buying motivations, decision styles, or brand perceptions not listed.

${businessContext ? `\n${businessContext}\n\nCRITICAL: If BUSINESS CONTEXT / KNOWLEDGE BASE contains data, you MUST use ONLY the products, customers, metrics, and news listed there. DO NOT invent any products, customers, metrics, or news. If a section says "NO DATA AVAILABLE" or "NOT AVAILABLE", DO NOT reference that type of information.\n` : '\n=== BUSINESS CONTEXT / KNOWLEDGE BASE ===\nNO DATA AVAILABLE - Do not reference any products, customers, metrics, or news.\n\n'}

NOTE: Brand DNA and Knowledge Base are EQUALLY IMPORTANT. Use both sources when available.

${previouslyGeneratedContext}

${campaign ? `CAMPAIGN CONTEXT:\n- Name: ${campaign.name}\n${campaign.description ? `- Description: ${campaign.description}` : ''}\n` : ''}

${contentTheme ? `CONTENT THEME: ${contentTheme}\n` : ''}
${postStructure ? `POST STRUCTURE: ${postStructure}\n` : ''}
${primaryPurpose ? `PRIMARY PURPOSE: ${primaryPurpose}\n` : ''}
${toneOfVoice || brandContext.tone ? `TONE OF VOICE: ${toneOfVoice || brandContext.tone}\n` : ''}
${lengthGuidance ? `LENGTH: ${lengthGuidance}\n` : ''}
${includeHashtags === 'always' ? 'INCLUDE HASHTAGS: Yes, add relevant hashtags\n' : includeHashtags === 'never' ? 'INCLUDE HASHTAGS: No, do not include hashtags\n' : ''}

${primaryUserRequest ? `CRITICAL: The user's request above is the PRIMARY directive. Follow it exactly. Use the brand context below only to inform tone and style, but the user's request takes absolute priority.` : 'Refine the post according to the refinement request while maintaining brand voice and ensuring it\'s engaging and appropriate for social media. Use ONLY the information provided in Brand DNA and Knowledge Base sections above.'}

CRITICAL: Output ONLY the refined post text content as plain text. Do NOT include any markdown formatting (no asterisks *, no bold **text**, no headers #, no bullet points with *, no code blocks). Do NOT include any explanations, headers, labels, or formatting like "Here's a social media post" or "**Post Copy:**" or "**Image/Video Suggestion:**". Return ONLY plain text that can be directly used in the social media post. Use regular line breaks for paragraphs, but no markdown syntax whatsoever.

CRITICAL: You MUST complete the entire post. Do NOT cut off mid-sentence. Ensure the post has a proper ending with complete sentences. The post must be fully formed and complete.`;
    } else {
      // New generation mode
      prompt = `You are creating a social media post for ${brandContext.brandName}.

CRITICAL RULE: You MUST ONLY use information provided in the sections below. DO NOT invent, fabricate, or make up ANY information including: brand values, target audience characteristics, products, customers, metrics, news, or content themes.

CRITICAL: Brand DNA and Knowledge Base are EQUALLY IMPORTANT primary sources. You must use BOTH when available. Do not prioritize one over the other or ignore either source.

${primaryUserRequest ? `USER REQUEST (HIGHEST PRIORITY - FOLLOW THIS EXACTLY):
${primaryUserRequest}

CRITICAL: The user's request above is the PRIMARY directive. Follow it exactly. Use the brand context below only to inform tone and style, but the user's request takes absolute priority. Create content that directly addresses what the user asked for.

` : ''}=== BRAND IDENTITY (REQUIRED - USE ONLY THESE VALUES) ===
- Brand Name: ${brandContext.brandName}
${brandContext.mission ? `- Mission: ${brandContext.mission}` : ''}
${brandContext.values ? `- Values: ${brandContext.values}` : ''}
${brandContext.tone ? `- Tone: ${brandContext.tone}` : ''}
${brandContext.energy ? `- Energy: ${brandContext.energy}` : ''}
${brandContext.tagline ? `- Tagline: ${brandContext.tagline}` : ''}
${brandContext.industry ? `- Industry: ${brandContext.industry}` : ''}
${brandContext.competitiveDifferentiators ? `- Competitive Differentiators: ${brandContext.competitiveDifferentiators}` : ''}
${brandContext.keyMessages ? `- Key Messages: ${brandContext.keyMessages}` : ''}

CRITICAL: You MUST use ONLY the brand identity provided above. DO NOT invent or modify these values.

=== TARGET AUDIENCE (REQUIRED - USE ONLY THIS DESCRIPTION AND CHARACTERISTICS) ===
- Description: ${targetAudienceContext.description || targetAudience || 'Not provided'}
${targetAudienceContext.demographics.ageRange ? `- Age Range: ${targetAudienceContext.demographics.ageRange}` : ''}
${targetAudienceContext.demographics.gender ? `- Gender: ${targetAudienceContext.demographics.gender}` : ''}
${targetAudienceContext.demographics.location ? `- Location: ${targetAudienceContext.demographics.location}` : ''}
${targetAudienceContext.demographics.incomeLevel ? `- Income Level: ${targetAudienceContext.demographics.incomeLevel}` : ''}
${targetAudienceContext.demographics.businessType ? `- Business Type: ${targetAudienceContext.demographics.businessType}` : ''}

Psychographics (USE ONLY THESE - DO NOT INVENT):
${targetAudienceContext.psychographics.painPoints ? `- Pain Points: ${targetAudienceContext.psychographics.painPoints}` : '- Pain Points: Not provided - Do not invent pain points'}
${targetAudienceContext.psychographics.goals ? `- Goals: ${targetAudienceContext.psychographics.goals}` : '- Goals: Not provided - Do not invent goals'}
${targetAudienceContext.psychographics.interests ? `- Interests: ${targetAudienceContext.psychographics.interests}` : '- Interests: Not provided - Do not invent interests'}
${targetAudienceContext.psychographics.lifestyle ? `- Lifestyle: ${targetAudienceContext.psychographics.lifestyle}` : '- Lifestyle: Not provided - Do not invent lifestyle characteristics'}
${targetAudienceContext.psychographics.buyingMotivations ? `- Buying Motivations: ${targetAudienceContext.psychographics.buyingMotivations}` : '- Buying Motivations: Not provided - Do not invent buying motivations'}
${targetAudienceContext.psychographics.decisionStyle ? `- Decision Style: ${targetAudienceContext.psychographics.decisionStyle}` : '- Decision Style: Not provided - Do not invent decision styles'}
${targetAudienceContext.psychographics.brandPerception ? `- Brand Perception: ${targetAudienceContext.psychographics.brandPerception}` : '- Brand Perception: Not provided - Do not invent brand perceptions'}
${targetAudienceContext.psychographics.influencers ? `- Influencers: ${targetAudienceContext.psychographics.influencers}` : ''}

CRITICAL: Use ONLY the target audience description and characteristics provided above. Do NOT invent demographics, pain points, goals, interests, lifestyle, buying motivations, decision styles, or brand perceptions not listed.

${businessContext ? `\n${businessContext}\n\nCRITICAL: If BUSINESS CONTEXT / KNOWLEDGE BASE contains data, you MUST use ONLY the products, customers, metrics, and news listed there. DO NOT invent any products, customers, metrics, or news. If a section says "NO DATA AVAILABLE" or "NOT AVAILABLE", DO NOT reference that type of information.\n` : '\n=== BUSINESS CONTEXT / KNOWLEDGE BASE ===\nNO DATA AVAILABLE - Do not reference any products, customers, metrics, or news.\n\n'}

NOTE: Brand DNA and Knowledge Base are EQUALLY IMPORTANT. Use both sources when available.

${previouslyGeneratedContext}

${campaign ? `CAMPAIGN CONTEXT:\n- Name: ${campaign.name}\n${campaign.description && !primaryUserRequest ? `- Description: ${campaign.description}` : ''}\n` : ''}

${contentTheme ? `CONTENT THEME: ${contentTheme}\n` : ''}
${postStructure ? `POST STRUCTURE: ${postStructure}\n` : ''}
${primaryPurpose ? `PRIMARY PURPOSE: ${primaryPurpose}\n` : ''}
${toneOfVoice || brandContext.tone ? `TONE OF VOICE: ${toneOfVoice || brandContext.tone}\n` : ''}
${lengthGuidance ? `LENGTH: ${lengthGuidance}\n` : ''}
${includeHashtags === 'always' ? 'INCLUDE HASHTAGS: Yes, add relevant hashtags\n' : includeHashtags === 'never' ? 'INCLUDE HASHTAGS: No, do not include hashtags\n' : includeHashtags === 'sometimes' ? 'INCLUDE HASHTAGS: Include hashtags if appropriate\n' : ''}

${primaryUserRequest ? '' : 'Create an engaging social media post that aligns with the brand voice and guidelines. Make it authentic, valuable, and appropriate for the target audience. Use ONLY the information provided in Brand DNA and Knowledge Base sections above. Before using any value, verify it exists in the provided sections above. Check BOTH Brand DNA and Knowledge Base sections.'}

${language && language !== 'en' ? `CRITICAL LANGUAGE REQUIREMENT: Generate the post content entirely in the language with code "${language}". All text, including hashtags if included, must be in this language. Do NOT mix languages.` : ''}

CRITICAL: Output ONLY the post text content as plain text. Do NOT include any markdown formatting (no asterisks *, no bold **text**, no headers #, no bullet points with *, no code blocks). Do NOT include any explanations, headers, labels, or formatting like "Here's a social media post" or "**Post Copy:**" or "**Image/Video Suggestion:**". Return ONLY plain text that can be directly used in the social media post. Use regular line breaks for paragraphs, but no markdown syntax whatsoever.

CRITICAL: You MUST complete the entire post. Do NOT cut off mid-sentence. Ensure the post has a proper ending with complete sentences. The post must be fully formed and complete.`;
    }

    // Generate content with Vertex AI
    const model = vertexAI.getGenerativeModel({
      model: 'gemini-3-flash-preview',
    });

    // Use rate limiter + retry with truncated exponential backoff as per Google's recommendations
    const result = await textGenerationLimiter.execute(async () => {
      return await retryWithBackoff(async () => {
        return await model.generateContent({
          contents: [{
            role: 'user',
            parts: [{ text: prompt }]
          }],
          generationConfig: {
            temperature: 0.9,
            maxOutputTokens: 8192, // Increased to prevent truncation - Gemini 2.5 Flash supports up to 8192 output tokens
            topP: 0.95,
            topK: 40,
          },
        });
      }, {
        maxRetries: 5, // Increased retries as per Google's recommendation
        initialDelayMs: 1000, // Start with 1s delay
        maxDelayMs: 30000, // Max 30s delay (truncated exponential backoff)
        backoffMultiplier: 2, // Double delay on each retry
        retryableErrors: (error: unknown) => {
          if (error instanceof Error) {
            const message = error.message.toLowerCase();
            return (
              message.includes('429') ||
              message.includes('rate limit') ||
              message.includes('resource exhausted') ||
              message.includes('too many requests') ||
              message.includes('quota exceeded')
            );
          }
          return false;
        }
      });
    });

    const response = result.response;
    const candidate = response.candidates?.[0];
    let generatedText = candidate?.content?.parts?.[0]?.text || '';
    const finishReason = candidate?.finishReason;
    
    // If truncated, retry with continuation prompt to complete the post
    if (finishReason === 'MAX_TOKENS' && generatedText) {
      // Check if text ends mid-sentence
      const endsWithPunctuation = generatedText.match(/[.!?]\s*$/);
      const endsMidSentence = !endsWithPunctuation && generatedText.trim().length > 0;
      
      if (endsMidSentence) {
        // Try to complete the truncated post
        try {
          const continuationPrompt = `Complete the following social media post. It was cut off mid-sentence. Finish it naturally with proper punctuation. Do not repeat any content, just complete it:

${generatedText}

Complete the post:`;
          
          const continuationResult = await textGenerationLimiter.execute(async () => {
            return await model.generateContent({
              contents: [{
                role: 'user',
                parts: [{ text: continuationPrompt }]
              }],
              generationConfig: {
                temperature: 0.9,
                maxOutputTokens: 2048, // Enough to complete the post
                topP: 0.95,
                topK: 40,
              },
            });
          });
          
          const continuationResponse = continuationResult.response;
          const continuationCandidate = continuationResponse.candidates?.[0];
          const continuationText = continuationCandidate?.content?.parts?.[0]?.text || '';
          
          if (continuationText) {
            // Append continuation, ensuring no duplication
            const lastSentence = generatedText.trim().split(/[.!?]\s*/).pop() || '';
            const continuationStarts = continuationText.trim().substring(0, Math.min(50, continuationText.length));
            
            // If continuation doesn't start with the last sentence, append it
            if (!continuationStarts.toLowerCase().includes(lastSentence.toLowerCase().substring(0, 20))) {
              generatedText = generatedText.trim() + ' ' + continuationText.trim();
            } else {
              // Continuation might have repeated content, just use the original
              generatedText = generatedText.trim();
            }
            
            // Ensure it ends with punctuation
            if (!generatedText.match(/[.!?]\s*$/)) {
              generatedText = generatedText.trim() + '.';
            }
          }
        } catch (continuationError) {
          // If continuation fails, at least ensure the text ends properly
          console.warn('Failed to complete truncated post:', continuationError);
          if (!generatedText.match(/[.!?]\s*$/)) {
            generatedText = generatedText.trim() + '.';
          }
        }
      } else if (!endsWithPunctuation) {
        // Text ends but without punctuation - add it
        generatedText = generatedText.trim() + '.';
      }
    }
    
    if (!generatedText) {
      throw new Error('No content generated from Gemini');
    }

    // Clean up any unwanted formatting or headers that might have been included
    // Remove common patterns like "Here's a social media post", "**Post Copy:**", etc.
    generatedText = generatedText
      .replace(/^.*?Here's a social media post.*?:?\s*/i, '')
      .replace(/^.*?Post Copy.*?:?\s*/i, '')
      .replace(/^\*\*Post Copy:\*\*\s*/i, '')
      .replace(/^\*\*Image\/Video Suggestion:\*\*.*?\n\n/gi, '')
      .replace(/^---\s*/gm, '')
      .replace(/^\*\*.*?:\*\*\s*/gm, '')
      // Remove markdown formatting
      .replace(/\*\*([^*]+)\*\*/g, '$1') // Remove bold **text**
      .replace(/\*([^*]+)\*/g, '$1') // Remove italic *text*
      .replace(/^#{1,6}\s+/gm, '') // Remove markdown headers (# Header)
      .replace(/^\*\s+/gm, '') // Remove bullet points (* item)
      .replace(/^-\s+/gm, '') // Remove bullet points (- item)
      .replace(/^\d+\.\s+/gm, '') // Remove numbered lists (1. item)
      .replace(/`([^`]+)`/g, '$1') // Remove inline code `code`
      .replace(/```[\s\S]*?```/g, '') // Remove code blocks
      .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1') // Remove markdown links [text](url) -> text
      .trim();

    // Calculate token usage and credits
    const usageMetadata = response.usageMetadata;
    const promptTokens = usageMetadata?.promptTokenCount || 0;
    const outputTokens = usageMetadata?.candidatesTokenCount || 0;
    const creditsUsed = calculateCreditsFromTokens(promptTokens, outputTokens);

    // Deduct credits and record overage to Stripe
    if (creditsUsed > 0) {
      try {
        await recordAICreditUsage(userId, creditsUsed);
      } catch (error) {
        console.error('Error recording AI credit usage:', error);
        // Don't fail the request if credit recording fails
      }
    }

    return NextResponse.json({
      success: true,
      content: generatedText.trim(),
      tokenUsage: {
        creditsUsed,
        promptTokens,
        outputTokens,
        totalTokens: promptTokens + outputTokens,
      },
    });

  } catch (error) {
    console.error('Error generating post:', error);
    const locale = getLocaleFromRequest(request)
    return NextResponse.json(
      { 
        error: getTranslatedError(locale, 'failed', 'Failed to generate post'),
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

