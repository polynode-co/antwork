import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { BrandDNA } from '@/types/database';
import { VertexAI } from '@google-cloud/vertexai';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { checkAICredits } from '@/lib/quota-helpers';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';

const adminDb = getAdminDb();

// Initialize Vertex AI
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';
const LOCATION = process.env.NEXT_PUBLIC_LOCATION || 'europe-west1';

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
      imagePrompt = `Create a social media image for this post.

POST TEXT:
${postText}

BRAND CONTEXT:
- Brand Name: ${brandContext.brandName}
${brandContext.mission ? `- Mission: ${brandContext.mission}` : ''}
${brandContext.values ? `- Values: ${brandContext.values}` : ''}

${contentTheme ? `CONTENT THEME: ${contentTheme}\n` : ''}
${primaryPurpose ? `PRIMARY PURPOSE: ${primaryPurpose}\n` : ''}
${targetAudience ? `TARGET AUDIENCE: ${targetAudience}\n` : ''}

Create an engaging, brand-appropriate image that complements the post text. The image should be visually appealing and relevant to the content.`;
    }

    // Generate image with Vertex AI (Gemini 2.5 Flash with image generation)
    const model = vertexAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
    });

    // Prepare content parts
    const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [
      { text: imagePrompt }
    ];

    // If refining existing image, include it
    if (existingImageBase64 && existingImageMimeType) {
      // Remove data URL prefix if present
      let base64Data = existingImageBase64;
      if (base64Data.includes(',')) {
        base64Data = base64Data.split(',')[1];
      }
      
      parts.unshift({
        inlineData: {
          mimeType: existingImageMimeType,
          data: base64Data,
        },
      });
    }

    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts,
      }],
      generationConfig: {
        temperature: 0.9,
        maxOutputTokens: 1024,
        topP: 0.95,
        topK: 40,
      },
    });

    const response = result.response;
    
    // Extract image from response (Gemini 2.5 Flash can generate images)
    // Note: This is a placeholder - actual image generation may require different handling
    const generatedContent = response.candidates?.[0]?.content?.parts?.[0]?.text || '';
    
    // For now, return a placeholder structure
    // TODO: Implement actual image generation when Gemini image generation API is available
    // This may require using a different model or API endpoint
    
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

    // TODO: Implement actual image generation
    // For now, return error indicating image generation needs to be implemented
    return NextResponse.json(
      { 
        error: 'Image generation not yet implemented',
        message: 'Image generation endpoint needs to be fully implemented with Gemini image generation API',
      },
      { status: 501 }
    );

    // When implemented, return:
    // return NextResponse.json({
    //   success: true,
    //   image: {
    //     base64Data: generatedImageBase64,
    //     mimeType: 'image/png',
    //   },
    //   tokenUsage: {
    //     creditsUsed,
    //     promptTokens,
    //     outputTokens,
    //     totalTokens: promptTokens + outputTokens,
    //   },
    // });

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

