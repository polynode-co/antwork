import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { BrandDNA } from '@/types/database';
import { checkAICredits } from '@/lib/quota-helpers';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { VertexAI } from '@google-cloud/vertexai';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';

const adminDb = getAdminDb();

// Initialize Vertex AI for Gemini API
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';
const LOCATION = process.env.NEXT_PUBLIC_LOCATION || 'europe-west1';

// Use gemini-2.5-flash-image for image generation
const IMAGE_MODEL = process.env.IMAGE_MODEL || 'gemini-2.5-flash-image';

const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: LOCATION,
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      workspaceId,
      brandName,
      postText,
      contentTheme,
      primaryPurpose,
      targetAudience,
      refinementPrompt,
      existingImageBase64,
      existingImageMimeType,
    } = body;

    // Validate required fields
    if (!workspaceId || !brandName || !postText) {
      return NextResponse.json(
        { error: 'Missing required fields: workspaceId, brandName, and postText are required' },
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

    // Get user ID from brand DNA (if available)
    const userId = brandDnaQuery.docs[0].data()?.userId as string | undefined;
    
    // Check AI credits (if userId available)
    if (userId) {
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
    }

    // Build prompt for image generation
    const brandContext = {
      brandName: brandDna.brandIdentity?.brandName || brandName,
      mission: brandDna.brandIdentity?.mission || '',
      values: Array.isArray(brandDna.brandIdentity?.values)
        ? brandDna.brandIdentity.values.join(', ')
        : brandDna.brandIdentity?.values || '',
    };

    let imagePrompt = '';
    
    if (refinementPrompt && existingImageBase64) {
      // Image refinement mode
      imagePrompt = `Refine this image based on the post text and refinement request.

POST TEXT:
${postText}

REFINEMENT REQUEST:
${refinementPrompt}

BRAND CONTEXT:
- Brand Name: ${brandContext.brandName}
${brandContext.mission ? `- Mission: ${brandContext.mission}` : ''}
${brandContext.values ? `- Values: ${brandContext.values}` : ''}

${contentTheme ? `CONTENT THEME: ${contentTheme}\n` : ''}
${primaryPurpose ? `PRIMARY PURPOSE: ${primaryPurpose}\n` : ''}
${targetAudience ? `TARGET AUDIENCE: ${targetAudience}\n` : ''}

Create a refined image that better matches the refinement request while maintaining brand consistency.`;
    } else {
      // New image generation mode
      imagePrompt = `Generate an image for this social media post.

POST TEXT:
${postText}

BRAND CONTEXT:
- Brand Name: ${brandContext.brandName}
${brandContext.mission ? `- Mission: ${brandContext.mission}` : ''}
${brandContext.values ? `- Values: ${brandContext.values}` : ''}

${contentTheme ? `CONTENT THEME: ${contentTheme}\n` : ''}
${primaryPurpose ? `PRIMARY PURPOSE: ${primaryPurpose}\n` : ''}
${targetAudience ? `TARGET AUDIENCE: ${targetAudience}\n` : ''}

Create an engaging, brand-appropriate image that complements the post text. The image should be visually appealing and relevant to the content. Generate a square image (1:1 aspect ratio) suitable for social media.`;
    }

    // Generate image using Gemini 2.5 Flash Image
    const model = vertexAI.getGenerativeModel({
      model: IMAGE_MODEL,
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
    }

    // Generate image with Gemini 2.5 Flash Image
    // The model automatically generates images when using gemini-2.5-flash-image
    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts: contentParts,
      }],
      generationConfig: {
        temperature: 0.9,
        topP: 0.95,
        topK: 40,
      },
    });

    const response = result.response;

    // Extract image from response
    // Gemini 2.5 Flash Image returns images in the parts array
    let generatedImageBase64: string | null = null;
    let imageMimeType = 'image/png'; // Default

    for (const candidate of response.candidates || []) {
      if (candidate.content?.parts) {
        for (const part of candidate.content.parts) {
          if (part.inlineData) {
            generatedImageBase64 = part.inlineData.data;
            imageMimeType = part.inlineData.mimeType || 'image/png';
            break;
          }
        }
      }
      if (generatedImageBase64) break;
    }

    if (!generatedImageBase64) {
      throw new Error('No image generated in Gemini API response');
    }

    // Calculate token usage and credits
    const usageMetadata = response.usageMetadata;
    const promptTokens = usageMetadata?.promptTokenCount || 0;
    const outputTokens = usageMetadata?.candidatesTokenCount || 0;
    const creditsUsed = calculateCreditsFromTokens(promptTokens, outputTokens);

    // Deduct credits and record overage to Stripe (if userId available)
    if (userId && creditsUsed > 0) {
      try {
        await recordAICreditUsage(userId, creditsUsed);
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
    return NextResponse.json(
      { 
        error: 'Failed to generate image',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

