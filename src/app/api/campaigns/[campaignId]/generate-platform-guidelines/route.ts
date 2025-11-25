import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { VertexAI } from '@google-cloud/vertexai';
import { Campaign, BrandDNA } from '@/types/database';
import { getPlatformSpecs } from '@/lib/platforms/common/media-specs';
import { retryWithBackoff } from '@/lib/utils/retry';

const adminDb = getAdminDb();

// Initialize Vertex AI
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';
const LOCATION = process.env.NEXT_PUBLIC_LOCATION || 'europe-west1';

const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: LOCATION,
});

interface PlatformGuidelines {
  toneOfVoice?: string[];
  postStructure?: string[];
  contentLength?: string;
  contentFormats?: string[];
  includeHashtags?: string;
}

/**
 * Generate platform-specific content guidelines using AI
 */
async function generatePlatformGuidelines(
  platform: string,
  campaign: Campaign,
  brandDna: BrandDNA,
  baseGuidelines: {
    toneOfVoice?: string[];
    postStructure?: string[];
    contentLength?: string;
    contentFormats?: string[];
    includeHashtags?: string;
  }
): Promise<PlatformGuidelines> {
  try {
    const platformSpecs = getPlatformSpecs(platform.toLowerCase());
    const platformName = platformSpecs?.displayName || platform;
    
    // Build media types list
    const supportedMediaTypes: string[] = [];
    if (platformSpecs?.mediaTypes) {
      if (platformSpecs.mediaTypes.image) supportedMediaTypes.push('image');
      if (platformSpecs.mediaTypes.video) supportedMediaTypes.push('video');
      if (platformSpecs.mediaTypes.document) supportedMediaTypes.push('document');
      if (platformSpecs.mediaTypes.gif) supportedMediaTypes.push('gif');
    }
    
    const mediaRequired = platformSpecs?.mediaTypes 
      ? Object.values(platformSpecs.mediaTypes).some(media => media?.required)
      : false;
    
    // Build prompt for platform-specific guidelines
    const prompt = `You are a social media content strategist. Generate optimized content guidelines for ${platformName} based on the campaign and brand context.

CRITICAL REQUIREMENT: All guidelines MUST maintain strict compliance with the brand DNA. Platform optimization should adapt HOW content is presented, not WHAT the brand stands for.

CAMPAIGN CONTEXT:
- Campaign Name: ${campaign.name}
${campaign.description ? `- Description: ${campaign.description}` : ''}
- Target Audience: ${campaign.settings?.targetAudience || 'Not specified'}
- Content Themes: ${campaign.settings?.contentTheme || 'Not specified'}
- Base Tone of Voice: ${Array.isArray(campaign.settings?.toneOfVoice) ? campaign.settings.toneOfVoice.join(', ') : campaign.settings?.toneOfVoice || 'Not specified'}
- Base Post Structure: ${Array.isArray(campaign.settings?.postStructure) ? campaign.settings.postStructure.join(', ') : campaign.settings?.postStructure || 'Not specified'}
- Base Content Length: ${campaign.settings?.contentLength || 'Not specified'}
- Base Content Formats: ${Array.isArray(campaign.settings?.contentFormats) ? campaign.settings.contentFormats.join(', ') : campaign.settings?.contentFormats || 'Not specified'}
- Include Hashtags: ${campaign.settings?.includeHashtags || 'sometimes'}

BRAND DNA (MUST BE RESPECTED IN ALL GUIDELINES):
- Brand Name: ${brandDna.brandIdentity?.brandName || 'Not specified'}
- Industry: ${brandDna.brandIdentity?.industry || 'Not specified'}
- Tagline: ${brandDna.brandIdentity?.tagline || 'Not specified'}
- Mission: ${brandDna.brandIdentity?.mission || 'Not specified'}
- Core Values: ${Array.isArray(brandDna.brandIdentity?.values) ? brandDna.brandIdentity.values.join(', ') : brandDna.brandIdentity?.values || 'Not specified'}
- Brand Tone: ${brandDna.brandIdentity?.tone || 'Not specified'}
- Key Messages: ${brandDna.contentGuidelines?.keyMessages || 'Not specified'}
- Content Themes: ${Array.isArray(brandDna.contentGuidelines?.contentThemes) ? brandDna.contentGuidelines.contentThemes.join(', ') : (typeof brandDna.contentGuidelines?.contentThemes === 'string' ? brandDna.contentGuidelines.contentThemes : 'Not specified')}
- Brand Tone of Voice: ${Array.isArray(brandDna.contentGuidelines?.toneOfVoice) ? brandDna.contentGuidelines.toneOfVoice.join(', ') : (brandDna.contentGuidelines?.toneOfVoice || 'Not specified')}
${brandDna.contentGuidelines?.doNotMention ? `- DO NOT MENTION: ${brandDna.contentGuidelines.doNotMention}` : ''}
- Competitive Differentiators: ${brandDna.brandIdentity?.competitiveDifferentiators || 'Not specified'}

PLATFORM SPECIFICATIONS:
- Platform: ${platformName}
${supportedMediaTypes.length > 0 ? `- Supported Media Types: ${supportedMediaTypes.join(', ')}` : ''}
${mediaRequired ? '- Media Required: Yes' : '- Media Required: No'}

TASK:
Generate optimized content guidelines specifically for ${platformName} that:
1. Adapt the base tone of voice to match ${platformName}'s audience and culture WHILE maintaining brand DNA compliance
   - The tone should reflect the brand's core values and mission
   - Platform adaptation should enhance, not contradict, the brand's identity
2. Recommend post structures that work best on ${platformName} while staying true to brand messaging
3. Suggest optimal content length for ${platformName} (considering character limits and user behavior)
4. Recommend content formats that perform well on ${platformName} and align with brand guidelines
5. Provide hashtag strategy for ${platformName} (considering platform-specific hashtag culture)

BRAND COMPLIANCE RULES:
- toneOfVoice must align with brand values and mission - adapt for platform but maintain brand essence
- All guidelines must respect the brand's key messages and competitive differentiators
- Content must never contradict or undermine the brand's core identity
- Platform optimization should enhance brand expression, not compromise it

OUTPUT FORMAT (JSON only, no markdown):
{
  "toneOfVoice": ["tone1", "tone2"],
  "postStructure": ["structure1", "structure2"],
  "contentLength": "Short|Medium|Long|Very Short",
  "contentFormats": ["format1", "format2"],
  "includeHashtags": "always|sometimes|never"
}

IMPORTANT:
- Return ONLY valid JSON, no markdown formatting, no explanations
- toneOfVoice should be an array of 1-3 tones that work well on ${platformName} AND align with brand DNA
- postStructure should be an array of 1-3 structures optimized for ${platformName} while maintaining brand messaging
- contentLength should be one value optimized for ${platformName}
- contentFormats should be an array of formats supported by ${platformName}
- includeHashtags should reflect ${platformName}'s hashtag culture
- ALL guidelines must ensure brand DNA compliance - platform optimization should enhance, not replace, brand identity

Generate the optimized guidelines for ${platformName} that maintain strict brand DNA compliance:`;

    const model = vertexAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
    });

    // Use retry logic to handle rate limiting (429 errors)
    const result = await retryWithBackoff(
      async () => {
        return await model.generateContent({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 500,
            topP: 0.95,
            topK: 40,
            responseMimeType: 'application/json', // Force JSON response to reduce parsing issues
          },
        });
      },
      {
        maxRetries: 5,
        initialDelayMs: 2000, // Start with 2 second delay
        maxDelayMs: 60000, // Max 60 seconds between retries
        backoffMultiplier: 2.5,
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

    const response = result.response;
    const text = response.candidates?.[0]?.content?.parts?.[0]?.text || '';
    
    // Parse JSON response with robust parsing
    let guidelines: PlatformGuidelines;
    try {
      // Clean the text: remove markdown code blocks
      let jsonText = text.trim();
      
      // Remove markdown code block markers (```json ... ```)
      jsonText = jsonText.replace(/^```json\s*/i, '');
      jsonText = jsonText.replace(/^```\s*/i, '');
      jsonText = jsonText.replace(/\s*```$/i, '');
      jsonText = jsonText.trim();
      
      // Extract JSON object - find content between first { and last }
      const firstBrace = jsonText.indexOf('{');
      const lastBrace = jsonText.lastIndexOf('}');
      
      if (firstBrace < 0) {
        // No opening brace found, response is likely incomplete
        throw new Error('No JSON object found in response');
      }
      
      if (lastBrace <= firstBrace) {
        // No closing brace or incomplete JSON - try to fix it
        // Count braces to find where we can safely truncate
        let openBraces = 0;
        let openBrackets = 0;
        let inString = false;
        let escapeNext = false;
        let lastValidIndex = -1;
        
        for (let i = firstBrace; i < jsonText.length; i++) {
          const char = jsonText[i];
          
          if (escapeNext) {
            escapeNext = false;
            continue;
          }
          
          if (char === '\\') {
            escapeNext = true;
            continue;
          }
          
          if (char === '"' && !escapeNext) {
            inString = !inString;
            continue;
          }
          
          if (inString) continue;
          
          if (char === '{') openBraces++;
          if (char === '}') {
            openBraces--;
            if (openBraces === 0 && openBrackets === 0) {
              lastValidIndex = i;
            }
          }
          if (char === '[') openBrackets++;
          if (char === ']') openBrackets--;
        }
        
        // If we found a valid closing point, use it
        if (lastValidIndex >= firstBrace) {
          jsonText = jsonText.substring(firstBrace, lastValidIndex + 1);
        } else {
          // No valid closing found - try to close incomplete structures
          // Remove incomplete trailing content
          let truncated = jsonText.substring(firstBrace);
          
          // Close any open strings
          let stringOpen = false;
          let escape = false;
          for (let i = truncated.length - 1; i >= 0; i--) {
            if (truncated[i] === '\\') {
              escape = !escape;
              continue;
            }
            if (truncated[i] === '"' && !escape) {
              stringOpen = !stringOpen;
              break;
            }
            escape = false;
          }
          
          // Count structures to close
          openBraces = 0;
          openBrackets = 0;
          inString = false;
          escapeNext = false;
          
          for (let i = 0; i < truncated.length; i++) {
            const char = truncated[i];
            if (escapeNext) {
              escapeNext = false;
              continue;
            }
            if (char === '\\') {
              escapeNext = true;
              continue;
            }
            if (char === '"' && !escapeNext) {
              inString = !inString;
              continue;
            }
            if (inString) continue;
            if (char === '{') openBraces++;
            if (char === '}') openBraces--;
            if (char === '[') openBrackets++;
            if (char === ']') openBrackets--;
          }
          
          // Close incomplete structures
          if (stringOpen) {
            truncated = truncated.replace(/"([^"]*)$/, '"$1"');
          }
          
          // Remove incomplete array/object values at the end
          truncated = truncated.replace(/,\s*$/, '');
          truncated = truncated.replace(/:\s*$/, ': null');
          
          // Close brackets and braces
          while (openBrackets > 0) {
            truncated += ']';
            openBrackets--;
          }
          while (openBraces > 0) {
            truncated += '}';
            openBraces--;
          }
          
          jsonText = truncated;
        }
      } else {
        jsonText = jsonText.substring(firstBrace, lastBrace + 1);
      }
      
      // Fix common JSON issues
      // 1. Remove trailing commas before closing braces/brackets
      jsonText = jsonText.replace(/,(\s*[}\]])/g, '$1');
      
      // 2. Fix unterminated strings - close any strings that are still open
      let fixedText = '';
      let inString = false;
      let escapeNext = false;
      
      for (let i = 0; i < jsonText.length; i++) {
        const char = jsonText[i];
        fixedText += char;
        
        if (escapeNext) {
          escapeNext = false;
          continue;
        }
        
        if (char === '\\') {
          escapeNext = true;
          continue;
        }
        
        if (char === '"' && !escapeNext) {
          inString = !inString;
        }
      }
      
      // If string is still open at the end, close it
      if (inString) {
        fixedText += '"';
      }
      
      jsonText = fixedText;
      
      // Try to parse - if it fails, try to extract partial data
      try {
        guidelines = JSON.parse(jsonText);
      } catch (finalParseError) {
        // Last resort: try to extract what we can from the partial JSON
        // Look for completed key-value pairs
        const partialGuidelines: PlatformGuidelines = {};
        
        // Try to extract toneOfVoice array
        const toneMatch = jsonText.match(/"toneOfVoice"\s*:\s*\[([^\]]*)\]/);
        if (toneMatch) {
          try {
            const toneArray = JSON.parse(`[${toneMatch[1]}]`);
            if (Array.isArray(toneArray)) {
              partialGuidelines.toneOfVoice = toneArray;
            }
          } catch {}
        }
        
        // Try to extract other fields similarly
        const structureMatch = jsonText.match(/"postStructure"\s*:\s*\[([^\]]*)\]/);
        if (structureMatch) {
          try {
            const structureArray = JSON.parse(`[${structureMatch[1]}]`);
            if (Array.isArray(structureArray)) {
              partialGuidelines.postStructure = structureArray;
            }
          } catch {}
        }
        
        // If we got any partial data, use it with fallbacks
        if (Object.keys(partialGuidelines).length > 0) {
          guidelines = {
            ...baseGuidelines,
            ...partialGuidelines,
          };
        } else {
          throw finalParseError;
        }
      }
    } catch (parseError) {
      console.error(`Failed to parse guidelines for ${platform}:`, parseError);
      console.error('Response text:', text.substring(0, 500));
      
      // Return base guidelines as fallback - don't retry parsing as it's likely malformed
      return baseGuidelines;
    }

    // Validate and normalize the response
    return {
      toneOfVoice: Array.isArray(guidelines.toneOfVoice) ? guidelines.toneOfVoice : baseGuidelines.toneOfVoice,
      postStructure: Array.isArray(guidelines.postStructure) ? guidelines.postStructure : baseGuidelines.postStructure,
      contentLength: guidelines.contentLength || baseGuidelines.contentLength,
      contentFormats: Array.isArray(guidelines.contentFormats) ? guidelines.contentFormats : baseGuidelines.contentFormats,
      includeHashtags: guidelines.includeHashtags || baseGuidelines.includeHashtags || 'sometimes',
    };
  } catch (error) {
    console.error(`Error generating guidelines for ${platform}:`, error);
    // Return base guidelines as fallback
    return baseGuidelines;
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const campaignId = params.campaignId;
    
    if (!campaignId) {
      return NextResponse.json(
        { error: 'Campaign ID is required' },
        { status: 400 }
      );
    }

    // Fetch campaign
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

    // Check if optimizeByPlatform is enabled
    if (!campaign.settings?.optimizeByPlatform) {
      return NextResponse.json(
        { error: 'Platform optimization is not enabled for this campaign' },
        { status: 400 }
      );
    }

    // Get platforms from campaign settings
    const platforms = campaign.settings?.platforms || [];
    if (platforms.length === 0) {
      return NextResponse.json(
        { error: 'No platforms specified for this campaign' },
        { status: 400 }
      );
    }

    // Fetch brand DNA
    const brandDnaQuery = await adminDb
      .collection('brand_dna')
      .where('workspaceId', '==', campaign.workspaceId)
      .limit(1)
      .get();

    if (brandDnaQuery.empty) {
      return NextResponse.json(
        { error: 'Brand DNA not found' },
        { status: 404 }
      );
    }

    const brandDna = brandDnaQuery.docs[0].data() as BrandDNA;

    // Base guidelines from campaign settings
    const baseGuidelines = {
      toneOfVoice: campaign.settings?.toneOfVoice || brandDna.contentGuidelines?.toneOfVoice || [],
      postStructure: campaign.settings?.postStructure || brandDna.contentGuidelines?.postStructure || [],
      contentLength: campaign.settings?.contentLength || brandDna.contentGuidelines?.length || 'Medium',
      contentFormats: campaign.settings?.contentFormats || brandDna.contentGuidelines?.formats || ['Text-only'],
      includeHashtags: campaign.settings?.includeHashtags || brandDna.contentGuidelines?.includeHashtags || 'sometimes',
    };

    // Generate guidelines for each platform
    const platformGuidelines: Record<string, PlatformGuidelines> = {};
    
    // Generate guidelines with staggered delays to avoid rate limiting
    // Process platforms sequentially with delays instead of all at once
    const results = [];
    for (let i = 0; i < platforms.length; i++) {
      const platform = platforms[i];
      
      // Add staggered delay to prevent rate limiting (except for first platform)
      if (i > 0) {
        const staggerDelay = i * 2000; // 2 seconds between each platform
        console.log(`⏳ Staggering platform ${platform} request by ${staggerDelay}ms to prevent rate limiting`);
        await new Promise(resolve => setTimeout(resolve, staggerDelay));
      }
      
      const guidelines = await generatePlatformGuidelines(
        platform,
        campaign,
        brandDna,
        baseGuidelines
      );
      results.push({ platform, guidelines });
    }
    
    // Build the platformGuidelines object
    results.forEach(({ platform, guidelines }) => {
      platformGuidelines[platform.toLowerCase()] = guidelines;
    });

    // Update campaign settings with platform-specific guidelines
    await adminDb.collection('campaigns').doc(campaignId).update({
      'settings.platformGuidelines': platformGuidelines,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      success: true,
      platformGuidelines,
      message: `Generated platform-specific guidelines for ${platforms.length} platform(s)`,
    });

  } catch (error) {
    console.error('Error generating platform guidelines:', error);
    return NextResponse.json(
      { 
        error: 'Failed to generate platform guidelines',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

