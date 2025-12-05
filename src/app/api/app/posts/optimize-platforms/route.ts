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
 * Format target audience data for prompt from BrandDNA structure
 */
function formatTargetAudienceForPrompt(brandDna: BrandDNA, fallbackAudience?: string): string {
  if (brandDna.targetAudience) {
    const fields = brandDna.targetAudience;
    const parts: string[] = [];
    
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
    if (fields.interests && fields.interests.length > 0) {
      parts.push(`Interests: ${fields.interests.join(', ')}`);
    }
    if (fields.lifestyle && fields.lifestyle.length > 0) {
      parts.push(`Lifestyle: ${fields.lifestyle.join(', ')}`);
    }
    if (fields.painPoints) {
      parts.push(`Pain Points: ${fields.painPoints}`);
    }
    if (fields.goals) {
      parts.push(`Goals: ${fields.goals}`);
    }
    
    return parts.length > 0 ? parts.join('; ') : (fallbackAudience || 'general audience');
  }
  
  return fallbackAudience || 'general audience';
}

/**
 * Get platform-specific optimization guidelines
 */
function getPlatformOptimizationGuidelines(platform: string, platformGuidelines?: {
  toneOfVoice?: string[];
  postStructure?: string[];
  contentLength?: string;
  includeHashtags?: string;
}): {
  toneOfVoice?: string;
  length?: string;
  includeHashtags?: string;
  platformSpecificNotes?: string;
} {
  const platformNotes: Record<string, string> = {
    x: 'Keep it concise (280 characters max), use hashtags strategically, engage with trending topics when relevant',
    linkedin: 'Professional tone, longer form content welcome, focus on value and insights, use hashtags sparingly',
    facebook: 'Conversational and friendly, encourage engagement, use hashtags moderately',
    threads: 'Similar to Instagram, visual-first thinking, concise but engaging',
    instagram: 'Visual-first, use hashtags liberally (5-10), emoji-friendly, concise captions',
    pinterest: 'Descriptive and keyword-rich, focus on searchability, use hashtags strategically',
    reddit: 'Authentic and community-focused, avoid overly promotional tone, follow subreddit rules',
    youtube: 'Engaging descriptions, use keywords for SEO, include call-to-action',
    tiktok: 'Trendy and engaging, use trending hashtags, keep it fun and authentic',
  };

  return {
    toneOfVoice: platformGuidelines?.toneOfVoice?.[0],
    length: platformGuidelines?.contentLength,
    includeHashtags: platformGuidelines?.includeHashtags,
    platformSpecificNotes: platformNotes[platform.toLowerCase()] || '',
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      workspaceId,
      brandName,
      basePostText,
      platforms, // Array of platform names: ['linkedin', 'x', 'facebook']
      platformGuidelines, // Record<string, PlatformGuidelines> - platform-specific guidelines
      campaign,
      targetAudience,
      contentTheme,
      primaryPurpose,
      theme,
    } = body;

    if (!workspaceId || !brandName || !basePostText || !platforms || !Array.isArray(platforms) || platforms.length === 0) {
      return NextResponse.json(
        { error: 'workspaceId, brandName, basePostText, and platforms array are required' },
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

    if (brandDna.brandIdentity?.brandName !== brandName) {
      return NextResponse.json(
        { error: 'Brand name mismatch' },
        { status: 404 }
      );
    }

    // Build platform-specific optimization instructions
    const platformInstructions = platforms.map((platform: string) => {
      const guidelines = platformGuidelines?.[platform.toLowerCase()];
      const optimization = getPlatformOptimizationGuidelines(platform, guidelines);
      
      return {
        platform,
        toneOfVoice: optimization.toneOfVoice || 'Match brand tone',
        length: optimization.length || 'Match original length',
        includeHashtags: optimization.includeHashtags === 'always' ? 'Yes' : optimization.includeHashtags === 'never' ? 'No' : 'When appropriate',
        notes: optimization.platformSpecificNotes,
      };
    });

    // Build the optimization prompt
    const prompt = `You are a social media content optimizer. You will optimize a base post for multiple platforms simultaneously.

BASE POST TEXT (this is the original post to optimize):
${basePostText}

BRAND PROFILE:
- Brand Name: ${brandDna.brandIdentity?.brandName || 'N/A'}
- Tagline: ${brandDna.brandIdentity?.tagline || 'N/A'}
- Mission: ${brandDna.brandIdentity?.mission || 'N/A'}
- Industry: ${brandDna.brandIdentity?.industry || 'N/A'}
- Tone of Voice: ${Array.isArray(brandDna.contentGuidelines?.toneOfVoice) ? brandDna.contentGuidelines.toneOfVoice.join(', ') : (brandDna.contentGuidelines?.toneOfVoice || 'Professional')}
- Values: ${Array.isArray(brandDna.brandIdentity?.values) ? brandDna.brandIdentity.values.join(', ') : (brandDna.brandIdentity?.values || 'N/A')}
- Target Audience: ${formatTargetAudienceForPrompt(brandDna, targetAudience)}
- Key Messages: ${brandDna.contentGuidelines?.keyMessages || 'N/A'}

CAMPAIGN CONTEXT:
- Campaign Name: ${campaign?.name || 'General Content'}
- Campaign Description: ${campaign?.description || 'N/A'}
- Theme: ${theme || contentTheme || 'N/A'}
- Primary Purpose: ${primaryPurpose || 'Engage'}

PLATFORMS TO OPTIMIZE FOR:
${platformInstructions.map((p, idx) => `
${idx + 1}. ${p.platform.toUpperCase()}:
   - Tone: ${p.toneOfVoice}
   - Length: ${p.length}
   - Hashtags: ${p.includeHashtags}
   - Platform Notes: ${p.notes}
`).join('')}

CRITICAL REQUIREMENTS:
- Optimize the BASE POST TEXT for EACH platform listed above
- Maintain the core message and intent of the base post
- Adapt tone, length, and style to match each platform's best practices
- Each platform version should feel native to that platform
- Keep hashtag usage appropriate for each platform
- DO NOT change the fundamental message or key points
- DO NOT use markdown formatting (no **bold**, *italic*, etc.)
- Return ONLY valid JSON with no extra text, comments, or markdown

Return a JSON object with this exact structure:
{
  "platforms": {
    "linkedin": "optimized text for LinkedIn...",
    "x": "optimized text for X...",
    "facebook": "optimized text for Facebook...",
    ...
  }
}

Generate optimized versions for ALL platforms listed above:`;

    // Initialize Gemini model
    const model = vertexAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
    });

    // Use retry logic to handle 429 rate limit errors
    const result = await retryWithBackoff(
      async () => {
        return await model.generateContent({
          contents: [{
            role: 'user',
            parts: [{ text: prompt }]
          }],
          generationConfig: {
            temperature: 0.7, // Balanced creativity and consistency
            maxOutputTokens: 8192,
            topP: 0.95,
            topK: 40,
            responseMimeType: 'application/json', // Force JSON response
          },
        });
      },
      {
        maxRetries: 3,
        initialDelayMs: 2000, // Start with 2 second delay
        maxDelayMs: 30000, // Max 30 seconds between retries
        backoffMultiplier: 2,
        retryableErrors: (error: unknown) => {
          // Retry on 429 (rate limit) and 500+ errors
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
    const generatedText = response.candidates?.[0]?.content?.parts?.[0]?.text || '';

    if (!generatedText) {
      throw new Error('No response from Gemini API');
    }

    // Parse JSON response
    let optimizedTexts: Record<string, string> = {};

    try {
      // Clean and extract JSON from response
      let jsonText = generatedText.trim();
      
      // Remove markdown code blocks
      jsonText = jsonText.replace(/```json\s*/gi, '').replace(/```\s*$/g, '').trim();
      
      // Try to find JSON object boundaries
      const jsonMatch = jsonText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        jsonText = jsonMatch[0];
      }
      
      // Fix common JSON issues
      const firstBrace = jsonText.indexOf('{');
      if (firstBrace < 0) {
        throw new Error('No JSON object found in response');
      }
      
      const lastBrace = jsonText.lastIndexOf('}');
      
      if (lastBrace <= firstBrace) {
        // Incomplete JSON - try to fix it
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
        
        if (lastValidIndex >= firstBrace) {
          jsonText = jsonText.substring(firstBrace, lastValidIndex + 1);
        } else {
          // No valid closing - try to close incomplete structures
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
          
          if (stringOpen) {
            truncated = truncated.replace(/"([^"]*)$/, '"$1"');
          }
          
          // Count structures properly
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
          
          truncated = truncated.replace(/,\s*$/, '');
          truncated = truncated.replace(/:\s*$/, ': ""');
          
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
      
      // Fix trailing commas
      jsonText = jsonText.replace(/,(\s*[}\]])/g, '$1');
      
      const parsed = JSON.parse(jsonText);
      
      if (parsed.platforms && typeof parsed.platforms === 'object') {
        // Normalize keys to lowercase for consistency
        optimizedTexts = Object.keys(parsed.platforms).reduce((acc, key) => {
          acc[key.toLowerCase()] = parsed.platforms[key];
          return acc;
        }, {} as Record<string, string>);
      } else {
        // Fallback: if structure is different, try to extract platform keys directly
        // Normalize keys to lowercase
        optimizedTexts = Object.keys(parsed).reduce((acc, key) => {
          acc[key.toLowerCase()] = parsed[key];
          return acc;
        }, {} as Record<string, string>);
      }
      
      // Validate that we have optimized text for all requested platforms
      const missingPlatforms = platforms.filter((p: string) => !optimizedTexts[p.toLowerCase()]);
      if (missingPlatforms.length > 0) {
        console.warn(`Missing optimized text for platforms: ${missingPlatforms.join(', ')}`);
        // Use base post as fallback for missing platforms
        missingPlatforms.forEach((p: string) => {
          optimizedTexts[p.toLowerCase()] = basePostText;
        });
      }
      
    } catch (parseError) {
      console.error('Failed to parse optimization response:', parseError);
      console.error('Raw response:', generatedText.substring(0, 500));
      
      // Fallback: return base post for all platforms
      platforms.forEach((p: string) => {
        optimizedTexts[p.toLowerCase()] = basePostText;
      });
    }

    // Extract token usage
    const usageMetadata = response.usageMetadata;
    const tokenUsage = {
      promptTokens: usageMetadata?.promptTokenCount || 0,
      outputTokens: usageMetadata?.candidatesTokenCount || 0,
      totalTokens: usageMetadata?.totalTokenCount || (usageMetadata?.promptTokenCount || 0) + (usageMetadata?.candidatesTokenCount || 0),
      creditsUsed: 0,
    };

    // Calculate AI credits
    const { calculateCreditsFromTokens } = await import('@/lib/ai-credits');
    tokenUsage.creditsUsed = calculateCreditsFromTokens(tokenUsage.promptTokens, tokenUsage.outputTokens);

    console.log('Platform optimization completed:', {
      platforms: Object.keys(optimizedTexts),
      tokenUsage,
    });

    return NextResponse.json({
      success: true,
      optimizedTexts, // Record<string, string> - platform name -> optimized text
      tokenUsage,
    });

  } catch (error) {
    console.error('Error optimizing post for platforms:', error);
    return NextResponse.json({
      error: 'Failed to optimize post for platforms',
      details: error instanceof Error ? error.message : String(error),
    }, { status: 500 });
  }
}

