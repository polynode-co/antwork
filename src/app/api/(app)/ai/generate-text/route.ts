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
 * Format business context data for prompt from KnowledgeBase structure
 */
function formatBusinessContextForPrompt(knowledgeBase: KnowledgeBase | null): string {
  const parts: string[] = [];

  if (!knowledgeBase) return '';

  // Products & Services
  if (knowledgeBase.products && knowledgeBase.products.length > 0) {
    const productsList = knowledgeBase.products.map((p, idx) => {
      const features = Array.isArray(p.keyFeatures) ? p.keyFeatures.join(', ') : p.keyFeatures || '';
      const benefits = Array.isArray(p.benefits) ? p.benefits.join(', ') : p.benefits || '';
      return `${idx + 1}. ${p.name}: ${p.description}${features ? ` | Features: ${features}` : ''}${benefits ? ` | Benefits: ${benefits}` : ''}${p.pricing ? ` | Pricing: ${p.pricing}` : ''}`;
    }).join('\n');
    parts.push(`PRODUCTS/SERVICES:\n${productsList}`);
  }

  // Case Studies
  if (knowledgeBase.caseStudies && knowledgeBase.caseStudies.length > 0) {
    const caseStudiesList = knowledgeBase.caseStudies.map((cs, idx) => {
      return `${idx + 1}. ${cs.customerName} (${cs.industry}): Problem - ${cs.problem} | Solution - ${cs.solution} | Results - ${cs.results}`;
    }).join('\n');
    parts.push(`CUSTOMER SUCCESS STORIES:\n${caseStudiesList}`);
  }

  // Metrics
  if (knowledgeBase.metrics && knowledgeBase.metrics.length > 0) {
    const metricsList = knowledgeBase.metrics.map(m => m.description).join(', ');
    parts.push(`KEY METRICS: ${metricsList}`);
  }

  // Recent News
  if (knowledgeBase.recentNews && knowledgeBase.recentNews.length > 0) {
    const newsList = knowledgeBase.recentNews.map((n, idx) => {
      return `${idx + 1}. [${n.date}] ${n.headline}: ${n.details}`;
    }).join('\n');
    parts.push(`RECENT NEWS & MILESTONES:\n${newsList}`);
  }

  // Content Assets
  if (knowledgeBase.contentAssets && knowledgeBase.contentAssets.length > 0) {
    const assetsList = knowledgeBase.contentAssets.map((a, idx) => {
      return `${idx + 1}. [${a.type.toUpperCase()}] ${a.title}: ${a.summary}${a.url ? ` | URL: ${a.url}` : ''}`;
    }).join('\n');
    parts.push(`CONTENT ASSETS TO REFERENCE:\n${assetsList}`);
  }

  return parts.length > 0 ? parts.join('\n\n') : '';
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
    } = body;

    // Validate required fields
    if (!workspaceId || !brandName) {
      return NextResponse.json(
        { error: 'Missing required fields: workspaceId and brandName are required' },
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
        { error: 'Brand DNA not found' },
        { status: 404 }
      );
    }

    const brandDna = brandDnaQuery.docs[0].data() as BrandDNA;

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

    // Build prompt
    const brandContext = {
      brandName: brandDna.brandIdentity?.brandName || brandName,
      mission: brandDna.brandIdentity?.mission || '',
      values: Array.isArray(brandDna.brandIdentity?.values)
        ? brandDna.brandIdentity.values.join(', ')
        : brandDna.brandIdentity?.values || '',
      tone: brandDna.brandIdentity?.tone || '',
      keyMessages: brandDna.contentGuidelines?.keyMessages || '',
    };

    const businessContext = formatBusinessContextForPrompt(knowledgeBase);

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

${primaryUserRequest ? `USER REQUEST (HIGHEST PRIORITY - FOLLOW THIS EXACTLY):
${primaryUserRequest}

` : ''}EXISTING POST:
${existingContent}

${primaryUserRequest ? '' : `REFINEMENT REQUEST:
${refinementPrompt}

`}BRAND CONTEXT:
- Brand Name: ${brandContext.brandName}
${brandContext.mission ? `- Mission: ${brandContext.mission}` : ''}
${brandContext.values ? `- Values: ${brandContext.values}` : ''}
${brandContext.tone ? `- Tone: ${brandContext.tone}` : ''}
${brandContext.keyMessages ? `- Key Messages: ${brandContext.keyMessages}` : ''}

${businessContext ? `BUSINESS CONTEXT:\n${businessContext}\n` : ''}

${campaign ? `CAMPAIGN CONTEXT:\n- Name: ${campaign.name}\n${campaign.description ? `- Description: ${campaign.description}` : ''}\n` : ''}

${targetAudience ? `TARGET AUDIENCE: ${targetAudience}\n` : ''}
${contentTheme ? `CONTENT THEME: ${contentTheme}\n` : ''}
${postStructure ? `POST STRUCTURE: ${postStructure}\n` : ''}
${primaryPurpose ? `PRIMARY PURPOSE: ${primaryPurpose}\n` : ''}
${toneOfVoice || brandContext.tone ? `TONE OF VOICE: ${toneOfVoice || brandContext.tone}\n` : ''}
${lengthGuidance ? `LENGTH: ${lengthGuidance}\n` : ''}
${includeHashtags === 'always' ? 'INCLUDE HASHTAGS: Yes, add relevant hashtags\n' : includeHashtags === 'never' ? 'INCLUDE HASHTAGS: No, do not include hashtags\n' : ''}

${primaryUserRequest ? `CRITICAL: The user's request above is the PRIMARY directive. Follow it exactly. Use the brand context below only to inform tone and style, but the user's request takes absolute priority.` : 'Refine the post according to the refinement request while maintaining brand voice and ensuring it\'s engaging and appropriate for social media.'}

CRITICAL: Output ONLY the refined post text content as plain text. Do NOT include any markdown formatting (no asterisks *, no bold **text**, no headers #, no bullet points with *, no code blocks). Do NOT include any explanations, headers, labels, or formatting like "Here's a social media post" or "**Post Copy:**" or "**Image/Video Suggestion:**". Return ONLY plain text that can be directly used in the social media post. Use regular line breaks for paragraphs, but no markdown syntax whatsoever.`;
    } else {
      // New generation mode
      prompt = `You are creating a social media post for ${brandContext.brandName}.

${primaryUserRequest ? `USER REQUEST (HIGHEST PRIORITY - FOLLOW THIS EXACTLY):
${primaryUserRequest}

CRITICAL: The user's request above is the PRIMARY directive. Follow it exactly. Use the brand context below only to inform tone and style, but the user's request takes absolute priority. Create content that directly addresses what the user asked for.

` : ''}BRAND CONTEXT:
- Brand Name: ${brandContext.brandName}
${brandContext.mission ? `- Mission: ${brandContext.mission}` : ''}
${brandContext.values ? `- Values: ${brandContext.values}` : ''}
${brandContext.tone ? `- Tone: ${brandContext.tone}` : ''}
${brandContext.keyMessages ? `- Key Messages: ${brandContext.keyMessages}` : ''}

${businessContext ? `BUSINESS CONTEXT (USE THIS REAL DATA - REFERENCE SPECIFIC PRODUCTS, CUSTOMERS, METRICS, AND NEWS):\n${businessContext}\n` : ''}

${campaign ? `CAMPAIGN CONTEXT:\n- Name: ${campaign.name}\n${campaign.description && !primaryUserRequest ? `- Description: ${campaign.description}` : ''}\n` : ''}

${targetAudience ? `TARGET AUDIENCE: ${targetAudience}\n` : ''}
${contentTheme ? `CONTENT THEME: ${contentTheme}\n` : ''}
${postStructure ? `POST STRUCTURE: ${postStructure}\n` : ''}
${primaryPurpose ? `PRIMARY PURPOSE: ${primaryPurpose}\n` : ''}
${toneOfVoice || brandContext.tone ? `TONE OF VOICE: ${toneOfVoice || brandContext.tone}\n` : ''}
${lengthGuidance ? `LENGTH: ${lengthGuidance}\n` : ''}
${includeHashtags === 'always' ? 'INCLUDE HASHTAGS: Yes, add relevant hashtags\n' : includeHashtags === 'never' ? 'INCLUDE HASHTAGS: No, do not include hashtags\n' : includeHashtags === 'sometimes' ? 'INCLUDE HASHTAGS: Include hashtags if appropriate\n' : ''}

${primaryUserRequest ? '' : 'Create an engaging social media post that aligns with the brand voice and guidelines. Make it authentic, valuable, and appropriate for the target audience.'}

CRITICAL: Output ONLY the post text content as plain text. Do NOT include any markdown formatting (no asterisks *, no bold **text**, no headers #, no bullet points with *, no code blocks). Do NOT include any explanations, headers, labels, or formatting like "Here's a social media post" or "**Post Copy:**" or "**Image/Video Suggestion:**". Return ONLY plain text that can be directly used in the social media post. Use regular line breaks for paragraphs, but no markdown syntax whatsoever.`;
    }

    // Generate content with Vertex AI
    const model = vertexAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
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
            maxOutputTokens: 1500, // Increased from 500 to allow for longer, complete posts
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
    let generatedText = response.candidates?.[0]?.content?.parts?.[0]?.text || '';
    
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
    return NextResponse.json(
      { 
        error: 'Failed to generate post',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

