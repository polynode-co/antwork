import { NextRequest, NextResponse } from 'next/server';
import { VertexAI } from '@google-cloud/vertexai';
import { getAdminDb } from '@/lib/firebase-admin';
import { BrandDNA } from '@/types/database';
import { retryWithBackoff } from '@/lib/utils/retry';

const adminDb = getAdminDb();

// Initialize Vertex AI
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';
const LOCATION = process.env.NEXT_PUBLIC_LOCATION || 'europe-west1';

const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: LOCATION,
});

/**
 * Centralized endpoint for generating images from post text
 * Used by both composer and campaign generation
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { 
      workspaceId, 
      brandName,
      postText, // The post text content to generate image for
      contentTheme,
      primaryPurpose,
      targetAudience,
      refinementPrompt, // Optional: user's refinement instructions for existing image
      existingImageBase64, // Optional: base64 encoded existing image being refined
      existingImageMimeType, // Optional: mime type of existing image (e.g., 'image/png')
    } = body;

    if (!workspaceId || !brandName || !postText) {
      return NextResponse.json(
        { error: 'workspaceId, brandName, and postText are required' },
        { status: 400 }
      );
    }

    const isRefinement = !!refinementPrompt

    // Log refinement request details
    if (isRefinement) {
      console.log('🖼️ Image refinement request received', {
        hasExistingImage: !!existingImageBase64,
        imageSize: existingImageBase64?.length || 0,
        mimeType: existingImageMimeType,
        refinementPrompt: refinementPrompt?.substring(0, 100),
      })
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

    // Helper function to format brand colors with detailed usage instructions
    const formatBrandColors = (colors?: { primary?: string; secondary?: string; accent?: string; background?: string; textPrimary?: string; textSecondary?: string }): string => {
      if (!colors) return 'Professional and modern colors';
      
      const colorInstructions: string[] = [];
      if (colors.primary) colorInstructions.push(`PRIMARY COLOR (${colors.primary}): Use prominently for main visual elements, key graphics, and primary call-to-action areas`);
      if (colors.secondary) colorInstructions.push(`SECONDARY COLOR (${colors.secondary}): Use for supporting elements, backgrounds, and secondary accents`);
      if (colors.accent) colorInstructions.push(`ACCENT COLOR (${colors.accent}): Use sparingly for highlights, important details, and visual interest points`);
      if (colors.background) colorInstructions.push(`BACKGROUND COLOR (${colors.background}): Use as the base background or main surface color`);
      if (colors.textPrimary) colorInstructions.push(`TEXT PRIMARY COLOR (${colors.textPrimary}): Use for main text and headings`);
      if (colors.textSecondary) colorInstructions.push(`TEXT SECONDARY COLOR (${colors.textSecondary}): Use for secondary text and captions`);
      
      return colorInstructions.length > 0 
        ? colorInstructions.join('\n') 
        : 'Professional and modern colors';
    };

    // Helper function to format typography information
    const formatTypography = (typography?: { fontFamilies?: { primary?: string; heading?: string; code?: string } }, fonts?: Array<{ family?: string }>): string => {
      const typographyInfo: string[] = [];
      
      if (typography?.fontFamilies) {
        if (typography.fontFamilies.primary) {
          typographyInfo.push(`Primary Font: ${typography.fontFamilies.primary} - Use for body text and general content`);
        }
        if (typography.fontFamilies.heading) {
          typographyInfo.push(`Heading Font: ${typography.fontFamilies.heading} - Use for titles, headlines, and prominent text`);
        }
        if (typography.fontFamilies.code) {
          typographyInfo.push(`Code Font: ${typography.fontFamilies.code} - Use for technical text or monospace needs`);
        }
      }
      
      // Fallback to fonts array if typography not available
      if (typographyInfo.length === 0 && fonts && fonts.length > 0) {
        const fontNames = fonts.map(f => f.family).filter(Boolean).join(', ');
        if (fontNames) {
          typographyInfo.push(`Brand Fonts: ${fontNames} - Use these font styles for any text in the image`);
        }
      }
      
      return typographyInfo.length > 0 
        ? typographyInfo.join('\n')
        : 'Use clean, modern typography that matches the brand tone';
    };

    // Build comprehensive brand identity section
    const branding = brandDna.brandIdentity?.branding;
    const logoUrl = branding?.logo;
    const colors = branding?.colors;
    const typography = branding?.typography;
    const fonts = branding?.fonts;
    const tone = brandDna.brandIdentity?.tone;
    const energy = brandDna.brandIdentity?.energy;
    const values = Array.isArray(brandDna.brandIdentity?.values) 
      ? brandDna.brandIdentity.values.join(', ') 
      : (brandDna.brandIdentity?.values || 'N/A');

    // Build image generation prompt
    const refinementHeader = isRefinement
      ? `${existingImageBase64 ? `IMPORTANT: An image has been provided above. This is the EXISTING image that you MUST REFINE. Do NOT create a new image from scratch.` : ''}

You are refining an existing social media image. ${existingImageBase64 ? `The image provided above is the current version that needs to be refined.` : `An image reference has been provided.`} Based on the user's refinement instructions below, create an IMPROVED VERSION of that specific image while maintaining its core composition, style, and elements that work well.

CRITICAL REQUIREMENTS FOR REFINEMENT:
1. You MUST use the provided image as the BASE/STARTING POINT
2. Apply ONLY the changes requested in the refinement instructions
3. Preserve all elements, colors, composition, and style that are NOT mentioned in the refinement instructions
4. The refined image should look like an improved version of the original, not a completely different image
5. Maintain the same overall visual structure and layout unless specifically asked to change it

POST TEXT CONTENT (the image MUST relate to this):
${postText.substring(0, 1000)}

USER'S REFINEMENT INSTRUCTIONS (apply these changes to the provided image):
${refinementPrompt}

`
      : `Create a high-quality, engaging social media image that DIRECTLY RELATES to and complements this post while STRONGLY INCORPORATING the brand's visual identity:

POST TEXT CONTENT (the image MUST relate to this):
${postText.substring(0, 1000)}

`;

    const imagePrompt = `${refinementHeader}═══════════════════════════════════════════════════════════════
BRAND IDENTITY REQUIREMENTS (CRITICAL - MUST BE VISIBLY INCORPORATED):
═══════════════════════════════════════════════════════════════

BRAND FOUNDATION:
- Brand Name: ${brandDna.brandIdentity?.brandName || 'N/A'}
- Industry: ${brandDna.brandIdentity?.industry || 'N/A'}
- Brand Tone: ${tone || 'Professional'}${energy ? `\n- Brand Energy: ${energy}` : ''}
- Core Values: ${values}

${logoUrl ? `\nLOGO INTEGRATION (REQUIRED):
- Logo URL: ${logoUrl}
- MUST prominently feature or incorporate the brand logo in the image
- Logo should be clearly visible and properly positioned
- If including text overlays, ensure logo placement doesn't conflict
- Logo can be integrated as watermark, corner placement, or central element depending on composition` : ''}

COLOR PALETTE (STRICT ADHERENCE REQUIRED):
${formatBrandColors(colors)}
- Colors must be used consistently throughout the image
- Maintain proper contrast ratios for readability
- The color scheme should be immediately recognizable as belonging to this brand

TYPOGRAPHY (IF TEXT IS INCLUDED):
${formatTypography(typography, fonts)}
- Any text overlays must use the brand's typography style
- Maintain brand consistency in font choices and text styling
- Ensure text is legible and matches the brand's visual language

VISUAL STYLE & TONE:
- Visual style must match the brand tone: ${tone || 'Professional'}
${energy ? `- Energy level: ${energy} - reflect this in the composition, colors, and overall feel` : ''}
- The image should feel authentic to the brand's personality
- Design should align with the brand's values: ${values}

POST CONTEXT:
${contentTheme ? `- Theme: ${contentTheme}` : ''}
${primaryPurpose ? `- Purpose: ${primaryPurpose}` : ''}
${targetAudience ? `- Target Audience: ${targetAudience}` : ''}

═══════════════════════════════════════════════════════════════
CRITICAL REQUIREMENTS:
═══════════════════════════════════════════════════════════════
${isRefinement ? `1. Follow the user's refinement instructions carefully while maintaining brand consistency
2. ` : '1. '}The image MUST directly relate to, illustrate, or complement the post text content above
${isRefinement ? `3. ` : '2. '}If the text mentions specific products, concepts, or ideas, the image should visually represent them
${isRefinement ? `4. ` : '3. '}The image should enhance understanding of the text or provide visual context
${isRefinement ? `5. ` : '4. '}BRAND IDENTITY MUST BE VISIBLY PRESENT:
   ${logoUrl ? '   - Logo must be prominently featured' : '   - Brand colors must dominate the color palette'}
   - Typography (if text included) must match brand fonts
   - Overall aesthetic must match brand tone and energy
${isRefinement ? `6. ` : '5. '}Make it suitable for social media (optimized for mobile viewing, typically 1080x1080 or 1200x630)
${isRefinement ? `7. ` : '6. '}Professional and on-brand design that reinforces brand recognition
${isRefinement ? `8. ` : '7. '}High quality and engaging visual
${isRefinement ? `9. ` : '8. '}The image should make sense when viewed alongside the text - they should tell a cohesive story
${isRefinement ? `10. ` : '9. '}The final image should be immediately recognizable as belonging to ${brandDna.brandIdentity?.brandName || 'this brand'}
${isRefinement ? `11. Apply the refinement instructions while preserving what works well in the original concept` : ''}`;

    // Initialize Gemini model for image generation
    const imageModel = vertexAI.getGenerativeModel({
      model: 'gemini-2.5-flash-image',
    });

    // Build parts array - include existing image if refining
    // IMPORTANT: For Gemini, the image should come FIRST, then the text prompt
    const parts: Array<{ text?: string; inlineData?: { data: string; mimeType: string } }> = []
    
    // Add existing image FIRST if refining (Gemini processes images before text)
    if (isRefinement && existingImageBase64) {
      console.log('🔍 Image refinement: Including existing image as reference', {
        hasImage: !!existingImageBase64,
        imageSize: existingImageBase64.length,
        mimeType: existingImageMimeType || 'image/png',
      })
      parts.push({
        inlineData: {
          data: existingImageBase64,
          mimeType: existingImageMimeType || 'image/png',
        }
      })
    } else if (isRefinement) {
      console.warn('⚠️ Image refinement requested but no existing image provided')
    }
    
    // Add text prompt AFTER the image
    parts.push({ text: imagePrompt })

    // Use retry logic with improved backoff for rate limiting
    const imageResult = await retryWithBackoff(
      async () => {
        return await imageModel.generateContent({
          contents: [{
            role: 'user',
            parts: parts as Array<{ text: string } | { inlineData: { data: string; mimeType: string } }>
          }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 8192,
            topP: 0.95,
            topK: 40,
          },
        });
      },
      {
        maxRetries: 5, // Increased retries
        initialDelayMs: 5000, // Start with 5 second delay
        maxDelayMs: 60000, // Max 60 seconds between retries
        backoffMultiplier: 2.5, // More aggressive backoff
        retryableErrors: (error: unknown) => {
          if (error instanceof Error) {
            const message = error.message.toLowerCase();
            return (
              message.includes('429') ||
              message.includes('rate limit') ||
              message.includes('resource exhausted') ||
              message.includes('too many requests') ||
              message.includes('500') ||
              message.includes('503') ||
              message.includes('502')
            );
          }
          return false;
        },
      }
    );

    const imageResponse = imageResult.response;
    
    // Extract image data from response
    const imageParts = imageResponse.candidates?.[0]?.content?.parts || [];
    
    let generatedImage: { base64Data?: string; mimeType?: string } | null = null;
    
    for (const part of imageParts) {
      if (part.inlineData) {
        generatedImage = {
          base64Data: part.inlineData.data,
          mimeType: part.inlineData.mimeType || 'image/png',
        };
        break;
      }
    }

    // Extract token usage for image generation
    const imageUsageMetadata = imageResponse.usageMetadata;
    const imageTokenUsage = {
      promptTokens: imageUsageMetadata?.promptTokenCount || 0,
      outputTokens: imageUsageMetadata?.candidatesTokenCount || 0,
      totalTokens: imageUsageMetadata?.totalTokenCount || (imageUsageMetadata?.promptTokenCount || 0) + (imageUsageMetadata?.candidatesTokenCount || 0),
      creditsUsed: 0,
    };

    // Calculate AI credits used for image
    const { calculateCreditsFromTokens } = await import('@/lib/ai-credits');
    imageTokenUsage.creditsUsed = calculateCreditsFromTokens(imageTokenUsage.promptTokens, imageTokenUsage.outputTokens);

    if (!generatedImage) {
      return NextResponse.json(
        { error: 'No image generated' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      image: {
        base64Data: generatedImage.base64Data,
        mimeType: generatedImage.mimeType,
      },
      tokenUsage: imageTokenUsage,
    });

  } catch (error) {
    console.error('Image Generation API Error:', error);
    return NextResponse.json({
      error: 'Failed to generate image',
      details: error instanceof Error ? error.message : String(error),
    }, { status: 500 });
  }
}

