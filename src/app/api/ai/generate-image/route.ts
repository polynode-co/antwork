import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { BrandDNA } from '@/types/database';
import { checkAICredits } from '@/lib/quota-helpers';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { VertexAI } from '@google-cloud/vertexai';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { retryWithBackoff } from '@/lib/utils/retry';
import { imageGenerationLimiter } from '@/lib/utils/rate-limiter';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { firestoreCache } from '@/lib/cache/firestore-cache';

const adminDb = getAdminDb();

// Initialize Vertex AI for Gemini API
// Use global endpoint as recommended by Google to reduce 429 errors
// See: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/provisioned-throughput/error-code-429
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';

// Use gemini-3.1-flash-image-preview for image generation
const IMAGE_MODEL = process.env.IMAGE_MODEL || 'gemini-3.1-flash-image-preview';

// Vertex AI instance (global region) - all image models are available globally
const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: 'global',
  apiEndpoint: 'aiplatform.googleapis.com',
});

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  imageUrl?: string;
  mode?: 'text' | 'image';
}

export async function POST(request: NextRequest) {
  try {
    // Check if this is an internal server-to-server call
    // Internal calls can pass userId in X-Internal-User-Id header
    const internalUserId = request.headers.get('X-Internal-User-Id');
    let userId: string;
    let isInternalCall = false;

    if (internalUserId && internalUserId.trim() !== '') {
      // Internal server call - use provided userId
      // IMPORTANT: Internal calls should NOT record credits here
      // The parent operation (e.g., generate-post) will record the combined credits
      userId = internalUserId;
      isInternalCall = true;
    } else {
      // External client call - verify authentication and subscription
      const authResult = await verifyAuthAndSubscription(request);
      if (authResult instanceof NextResponse) {
        return authResult; // Return error response
      }
      userId = authResult.userId;
    }

    // Validate userId is present
    if (!userId || userId.trim() === '') {
      return NextResponse.json(
        { error: 'User ID is required' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const {
      workspaceId,
      brandName,
      postText,
      goal,
      postFocus,
      voice,
      targetAudience,
      imageInstructions, // User-provided image generation instructions
      refinementPrompt,
      existingImageBase64,
      existingImageMimeType,
      messages, // Array of previous conversation messages
      model, // Selected image model from client
    } = body;


    // Validate required fields
    if (!workspaceId || !brandName || !postText) {
      return NextResponse.json(
        { error: 'Missing required fields: workspaceId, brandName, and postText are required' },
        { status: 400 }
      );
    }

    // Fetch brand DNA (with in-memory cache)
    // Social-first: gracefully handle missing brand DNA
    const brandDnaCacheKey = `brand_dna:${workspaceId}`;
    let brandDna = firestoreCache.get<BrandDNA>(brandDnaCacheKey);
    if (!brandDna) {
      const brandDnaQuery = await adminDb
        .collection('brand_dna')
        .where('workspaceId', '==', workspaceId)
        .limit(1)
        .get();

      if (brandDnaQuery.empty) {
        brandDna = { workspaceId, brandIdentity: { brandName: '' }, contentGuidelines: {} } as BrandDNA;
      } else {
        brandDna = brandDnaQuery.docs[0].data() as BrandDNA;
        firestoreCache.set(brandDnaCacheKey, brandDna);
      }
    }

    // Check AI credits before generation
    try {
      await checkAICredits(userId, 1); // Estimate 1 credit for image generation
    } catch (error) {
      return NextResponse.json(
        { 
          error: error instanceof Error ? error.message : 'Insufficient AI credits',
        },
        { status: 403 }
      );
    }

    // Build comprehensive brand context for image generation
    const branding = brandDna.brandIdentity?.branding;
    const brandContext = {
      brandName: brandDna.brandIdentity?.brandName || brandName,
      // Branding elements
      logo: branding?.logo ? 'Brand has a logo (reference brand visual identity)' : '',
      colors: branding?.colors ? {
        primary: branding.colors.primary || '',
        secondary: branding.colors.secondary || '',
        accent: branding.colors.accent || '',
        background: branding.colors.background || '',
        textPrimary: branding.colors.textPrimary || '',
        textSecondary: branding.colors.textSecondary || '',
      } : null,
      fonts: branding?.fonts ? branding.fonts.map(f => f.family).filter(Boolean) : [],
      typography: branding?.typography ? {
        primary: branding.typography.fontFamilies?.primary || '',
        heading: branding.typography.fontFamilies?.heading || '',
        code: branding.typography.fontFamilies?.code || '',
      } : null,
    };

    // Build brand identity section for prompt
    const buildBrandIdentitySection = () => {
      const sections: string[] = [];
      
      sections.push(`BRAND IDENTITY (CRITICAL - USE THESE ELEMENTS IN THE IMAGE):`);
      sections.push(`- Brand Name: ${brandContext.brandName}`);
      
      
      // Brand colors - CRITICAL for visual consistency
      if (brandContext.colors) {
        const colorParts: string[] = [];
        if (brandContext.colors.primary) colorParts.push(`Primary: ${brandContext.colors.primary}`);
        if (brandContext.colors.secondary) colorParts.push(`Secondary: ${brandContext.colors.secondary}`);
        if (brandContext.colors.accent) colorParts.push(`Accent: ${brandContext.colors.accent}`);
        if (brandContext.colors.background) colorParts.push(`Background: ${brandContext.colors.background}`);
        if (brandContext.colors.textPrimary) colorParts.push(`Text Primary: ${brandContext.colors.textPrimary}`);
        if (brandContext.colors.textSecondary) colorParts.push(`Text Secondary: ${brandContext.colors.textSecondary}`);
        
        if (colorParts.length > 0) {
          sections.push(`- Brand Colors: ${colorParts.join(', ')}`);
          sections.push(`  CRITICAL: Use these exact brand colors in the image. The color palette is essential for brand recognition.`);
        }
      }
      
      // Typography/Fonts
      const allFonts: string[] = [];
      if (brandContext.typography?.primary) allFonts.push(`Primary: ${brandContext.typography.primary}`);
      if (brandContext.typography?.heading) allFonts.push(`Heading: ${brandContext.typography.heading}`);
      if (brandContext.typography?.code) allFonts.push(`Code: ${brandContext.typography.code}`);
      if (brandContext.fonts.length > 0) {
        allFonts.push(...brandContext.fonts.map(f => `Font: ${f}`));
      }
      
      if (allFonts.length > 0) {
        sections.push(`- Typography: ${allFonts.join(', ')}`);
        sections.push(`  IMPORTANT: If text appears in the image, use typography that matches these brand fonts.`);
      }
      
      // Logo
      if (brandContext.logo) {
        sections.push(`- Logo: ${brandContext.logo}`);
        sections.push(`  IMPORTANT: Incorporate brand visual identity elements consistent with the brand logo.`);
      }
      
      return sections.join('\n');
    };
    
    const brandIdentitySection = buildBrandIdentitySection();
    
    // Build conversation history context if messages provided
    const buildConversationContext = () => {
      if (!messages || !Array.isArray(messages) || messages.length === 0) {
        return '';
      }
      
      const conversationLines: string[] = ['CONVERSATION HISTORY:'];
      conversationLines.push('Previous interactions that provide context for this image generation:');
      conversationLines.push('');
      
      messages.forEach((msg: ChatMessage) => {
        if (msg.mode === 'image' && msg.imageUrl) {
          conversationLines.push(`User requested: "${msg.content}"`);
          conversationLines.push(`Result: An image was generated for this request`);
        } else if (msg.role === 'user') {
          conversationLines.push(`User: ${msg.content}`);
        } else {
          conversationLines.push(`Assistant: ${msg.content}`);
        }
      });
      
      conversationLines.push('');
      conversationLines.push('IMPORTANT: Use this conversation history to understand the iterative refinements requested. Each new request builds upon previous feedback.');
      conversationLines.push('');
      
      return conversationLines.join('\n');
    };
    
    const conversationContext = buildConversationContext();
    
    let imagePrompt = '';
    
    
    if (refinementPrompt && existingImageBase64) {
      
      // Generate new image with reference image (iteration mode)
      imagePrompt = `IMPORTANT: You are iterating on an existing image. The user wants to modify the provided reference image based on their specific request.1

POST TEXT:
${postText}

${conversationContext}

USER REFINEMENT REQUEST:
${refinementPrompt}

REFERENCE IMAGE (CURRENT VERSION):
The image above is the current version that needs to be modified. Your task is to generate a new version of this image that:
1. KEEPS the same overall composition, layout, and key visual elements from the reference image
2. APPLIES the specific changes requested by the user in their refinement request
3. MAINTAINS visual continuity - the new image should look like an evolved version of the reference, not a completely different image
4. PRESERVES elements that weren't mentioned in the refinement request

Think of this as an iterative design process where you're making targeted improvements to an existing image, not creating something from scratch.

${brandIdentitySection}

${goal ? `GOAL: ${goal}\n` : ''}
${postFocus ? `TOPIC DESCRIPTION: ${postFocus}\n` : ''}
${voice ? `VOICE: ${voice}\n` : ''}
${imageInstructions ? `IMAGE INSTRUCTIONS: ${imageInstructions}\n` : ''}
${targetAudience ? `TARGET AUDIENCE: ${targetAudience}\n` : ''}

CRITICAL REQUIREMENTS:
- Generate a completely new image inspired by the reference image
- The new image should incorporate visual elements, style, or composition from the reference while following the user prompt
- Maintain strict adherence to the brand colors specified above
- Use brand typography if text appears in the image
- Ensure visual consistency with brand identity
- Create an image that matches the user prompt while drawing inspiration from the reference image`;
    } else if (refinementPrompt) {
      // Refinement without reference image (iterative generation based on conversation)
      imagePrompt = `Generate an image for this social media post based on the user's iterative refinement requests.

POST TEXT:
${postText}

${conversationContext}

USER PROMPT:
${refinementPrompt}

${brandIdentitySection}

${goal ? `GOAL: ${goal}\n` : ''}
${postFocus ? `TOPIC DESCRIPTION: ${postFocus}\n` : ''}
${voice ? `VOICE: ${voice}\n` : ''}
${imageInstructions ? `IMAGE INSTRUCTIONS: ${imageInstructions}\n` : ''}
${targetAudience ? `TARGET AUDIENCE: ${targetAudience}\n` : ''}

CRITICAL REQUIREMENTS:
- This is an iterative refinement based on previous feedback in the conversation history
- Generate a new image that addresses the user's specific refinement request
- MUST use the exact brand colors specified above throughout the image
- If text appears in the image, use the brand typography specified above
- Ensure visual consistency with brand identity, logo, and overall brand aesthetic
- The image must reflect a professional and dynamic brand tone
- Create an engaging, brand-appropriate image that incorporates the user's feedback
- Generate a square image (1:1 aspect ratio) suitable for social media`;
    } else {
      // New image generation mode
      imagePrompt = `Generate an image for this social media post.

POST TEXT:
${postText}

${conversationContext ? conversationContext : ''}

${brandIdentitySection}

${goal ? `GOAL: ${goal}\n` : ''}
${postFocus ? `TOPIC DESCRIPTION: ${postFocus}\n` : ''}
${voice ? `VOICE: ${voice}\n` : ''}
${imageInstructions ? `IMAGE INSTRUCTIONS: ${imageInstructions}\n` : ''}
${targetAudience ? `TARGET AUDIENCE: ${targetAudience}\n` : ''}

CRITICAL REQUIREMENTS:
- MUST use the exact brand colors specified above throughout the image
- If text appears in the image, use the brand typography specified above
- Ensure visual consistency with brand identity, logo, and overall brand aesthetic
- The image must reflect a professional and dynamic brand tone
- Create an engaging, brand-appropriate image that complements the post text
- The image should be visually appealing, relevant to the content, and instantly recognizable as belonging to this brand
- Generate a square image (1:1 aspect ratio) suitable for social media

The brand colors, typography, and visual identity are non-negotiable - they define what makes this brand unique and must be prominently featured in the image.`;
    }


    // Generate image using the selected model or default
    const selectedImageModel = model || IMAGE_MODEL;
    const generativeModel = vertexAI.getGenerativeModel({
      model: selectedImageModel,
    });

    // Prepare content parts for the request
    // For Gemini 2.5 Flash Image, we can include both text and image inputs
    const contentParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
      { text: imagePrompt }
    ];

    // If there's an existing image for refinement, include it
    if (existingImageBase64 && existingImageMimeType) {
      contentParts.push({
        inlineData: {
          mimeType: existingImageMimeType,
          data: existingImageBase64,
        },
      });
    } else {
    }

    // Generate image with the selected model
    // The model automatically generates images when using image models
    // Use rate limiter + retry with truncated exponential backoff as per Google's recommendations
    const result = await imageGenerationLimiter.execute(async () => {
      return await retryWithBackoff(async () => {
        return await generativeModel.generateContent({
          contents: [{
            role: 'user',
            parts: contentParts,
          }],
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          generationConfig: {
            temperature: 0.9,
            topP: 0.95,
            topK: 40,
            // AI chat mode (has messages) needs both text and image output
            // Direct generation only needs image output
            // responseModalities is a valid API parameter but not yet in SDK types
            responseModalities: messages && messages.length > 0 ? ['TEXT', 'IMAGE'] : ['IMAGE'],
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          } as any,
        });
      }, {
        maxRetries: 5, // Increased retries as per Google's recommendation
        initialDelayMs: 2000, // Start with 2s delay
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

    // Extract image from response
    // Gemini 2.5 Flash Image returns images in the parts array
    let generatedImageBase64: string | null = null;
    let imageMimeType = 'image/png'; // Default

    // Check all candidates and parts for image data
    for (const candidate of response.candidates || []) {
      if (candidate.content?.parts) {
        for (const part of candidate.content.parts) {
          // Check for inlineData (base64 image)
          if (part.inlineData) {
            generatedImageBase64 = part.inlineData.data;
            imageMimeType = part.inlineData.mimeType || 'image/png';
            break;
          }
          // Also check for text that might contain image reference
          // Some models return text with image data
          if (part.text && part.text.includes('data:image')) {
            const match = part.text.match(/data:image\/([^;]+);base64,([A-Za-z0-9+/=]+)/);
            if (match) {
              generatedImageBase64 = match[2];
              imageMimeType = `image/${match[1]}`;
              break;
            }
          }
        }
      }
      if (generatedImageBase64) break;
    }

    if (!generatedImageBase64) {
      // Enhanced error message with response details for debugging
      const responseStr = JSON.stringify(response, null, 2);
      const errorDetails = {
        candidatesCount: response.candidates?.length || 0,
        finishReason: response.candidates?.[0]?.finishReason,
        safetyRatings: response.candidates?.[0]?.safetyRatings,
        responsePreview: responseStr.substring(0, 500),
      };
      console.error('Image generation failed - response structure:', errorDetails);
      throw new Error(`No image generated in Gemini API response. Finish reason: ${response.candidates?.[0]?.finishReason || 'unknown'}. Check logs for details.`);
    }

    // Calculate token usage and credits
    const usageMetadata = response.usageMetadata;
    const promptTokens = usageMetadata?.promptTokenCount || 0;
    const outputTokens = usageMetadata?.candidatesTokenCount || 0;
    const creditsUsed = calculateCreditsFromTokens(promptTokens, outputTokens);

    // Deduct credits and record overage to Stripe
    // IMPORTANT: Skip recording for internal calls - the parent operation will record combined credits
    if (creditsUsed > 0 && !isInternalCall) {
      try {
        await recordAICreditUsage(userId, creditsUsed, {
          workspaceId,
          operation: 'image-generation',
          tokenUsage: {
            promptTokens,
            outputTokens,
            totalTokens: promptTokens + outputTokens,
          },
        });
      } catch (error) {
        console.error('Error recording AI credit usage:', error);
        // Don't fail the request if credit recording fails
      }
    }

    // Return the generated image
    return NextResponse.json({
      success: true,
      image: {
        base64Data: generatedImageBase64,
        mimeType: imageMimeType,
      },
      tokenUsage: {
        creditsUsed,
        promptTokens,
        outputTokens,
        totalTokens: promptTokens + outputTokens,
      },
    });

  } catch (error) {
    console.error('Error generating image:', error);
    const errorMsg = error instanceof Error ? error.message.toLowerCase() : '';
    const isRateLimited = errorMsg.includes('429') || errorMsg.includes('resource exhausted') || errorMsg.includes('rate limit') || errorMsg.includes('quota') || errorMsg.includes('too many requests');

    return NextResponse.json(
      {
        error: isRateLimited
          ? 'The image generation service is temporarily busy. Please try again in a moment.'
          : 'Failed to generate image. Please try again with a different description.',
      },
      { status: isRateLimited ? 429 : 500 }
    );
  }
}

