import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import {
  getFirecrawl,
  withTimeout,
  withRetry,
  normalizeUrl,
  handleExtractionError,
  isInsufficientCreditsError
} from '@/app/api/ai/brand/extract/shared';
import { initializeAdmin, adminDb, admin } from '@/lib/firebase-admin';
import {
  getVertexAIModel,
  buildToolsForGeneration,
  buildBaseSystemInstruction,
  TEXT_MODEL
} from '@/lib/ai/shared-helpers';
import type { ContentGuidelines } from '@/types/database';
import { SUPPORTED_LANGUAGES } from '@/lib/languages';

interface QuickBrandingInfo {
  logo?: string;
  images?: {
    logo?: string;
    favicon?: string;
    ogImage?: string;
  };
  colors?: {
    primary?: string;
    secondary?: string;
    accent?: string;
    background?: string;
    textPrimary?: string;
    textSecondary?: string;
  };
  typography?: {
    fontFamilies?: {
      primary?: string;
      heading?: string;
    };
  };
  brandName?: string;
  websiteContent?: string; // Markdown content from the homepage
}

/**
 * Extract brand name from domain without TLD
 * e.g., "antwork.io" -> "Antwork", "example.com" -> "Example"
 */
function getBrandNameFromDomain(websiteUrl: string): string {
  try {
    const url = new URL(websiteUrl.startsWith('http') ? websiteUrl : `https://${websiteUrl}`);
    const hostname = url.hostname.replace(/^www\./, '');
    const parts = hostname.split('.');
    
    // Get the domain name (before the TLD)
    const domainName = parts.length > 1 ? parts[0] : parts[0];
    
    // Capitalize first letter
    return domainName.charAt(0).toUpperCase() + domainName.slice(1);
  } catch (error) {
    console.error('[Brand Setup] Error extracting brand name from domain:', error);
    return '';
  }
}

/**
 * Check if logo URL is a valid brand logo (not a social media logo)
 * More permissive - accepts any logo that isn't from social media sites or named after social platforms
 */
function isValidBrandLogo(logoUrl: string | undefined): boolean {
  if (!logoUrl) {
    console.log('[Brand Setup] Logo validation: no URL provided');
    return false;
  }
  
  // List of social media keywords to exclude (check both hostname and filename)
  const socialKeywords = [
    'facebook', 'twitter', 'x-logo', 'linkedin', 'instagram',
    'youtube', 'tiktok', 'pinterest', 'threads',
    'snapchat', 'whatsapp', 'telegram', 'wechat'
  ];
  
  try {
    const urlObj = new URL(logoUrl);
    const logoHostname = urlObj.hostname.toLowerCase();
    const logoPath = urlObj.pathname.toLowerCase();
    
    console.log('[Brand Setup] Validating logo:', { url: logoUrl, hostname: logoHostname, path: logoPath });
    
    // Check if it's a social media logo (in hostname, path, or filename)
    const isSocialMediaLogo = socialKeywords.some(keyword => {
      // Check hostname
      if (logoHostname.includes(keyword)) return true;
      
      // Check if filename contains social media keyword
      // e.g., "linkedin-logo.svg", "facebook-icon.png", "twitter.svg"
      const filename = logoPath.split('/').pop() || '';
      if (filename.includes(keyword)) return true;
      
      // Check full path
      if (logoPath.includes(keyword)) return true;
      
      return false;
    });
    
    if (isSocialMediaLogo) {
      console.log('[Brand Setup] Rejected - social media logo detected:', logoUrl);
      return false;
    }
    
    // Accept all other logos (CDNs, hosting services, etc.)
    console.log('[Brand Setup] Accepted logo from:', logoHostname);
    return true;
  } catch (error) {
    // If URL parsing fails, be permissive and accept it anyway
    // The download attempt will fail if it's truly invalid
    console.warn('[Brand Setup] Could not parse logo URL, accepting anyway:', logoUrl, error);
    return true;
  }
}

/**
 * Save logo to Firebase Storage media library
 */
async function saveLogoToMediaLibrary(
  logoUrl: string,
  workspaceId: string,
  userId: string
): Promise<string | null> {
  try {
    initializeAdmin();
    const bucket = admin.storage().bucket();
    
    // Download the logo
    const response = await fetch(logoUrl);
    if (!response.ok) {
      console.warn('[Brand Setup] Failed to download logo:', response.statusText);
      return null;
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    const contentType = response.headers.get('content-type') || 'image/png';
    
    // Determine file extension
    let extension = 'png';
    if (contentType.includes('jpeg') || contentType.includes('jpg')) extension = 'jpg';
    else if (contentType.includes('png')) extension = 'png';
    else if (contentType.includes('svg')) extension = 'svg';
    else if (contentType.includes('webp')) extension = 'webp';

    // Generate unique filename
    const filename = `logo-${Date.now()}.${extension}`;
    const filePath = `workspaces/${workspaceId}/media/${filename}`;

    // Upload to Firebase Storage
    const file = bucket.file(filePath);
    await file.save(buffer, {
      metadata: {
        contentType,
        metadata: {
          uploadedBy: userId,
          uploadedAt: new Date().toISOString(),
          source: 'brand-extraction',
        },
      },
    });

    // Get the public URL (bucket should be publicly accessible via Storage rules)
    // Don't call makePublic() if uniform bucket-level access is enabled
    const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(filePath)}?alt=media`;
    
    console.log('[Brand Setup] Logo saved to media library:', publicUrl);
    return publicUrl;
  } catch (error) {
    console.error('[Brand Setup] Error saving logo to media library:', error);
    return null;
  }
}

/**
 * Check if error is a DNS resolution error
 */
function isDnsResolutionError(error: unknown): boolean {
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    return message.includes('dns resolution failed') || 
           message.includes('getaddrinfo') ||
           message.includes('enotfound');
  }
  return false;
}

/**
 * Get alternate URL formats (with/without www.) for DNS fallback
 */
function getAlternateUrl(url: string): string | null {
  try {
    const urlObj = new URL(url);
    const hostname = urlObj.hostname;
    
    // If hostname starts with www., try without it
    if (hostname.startsWith('www.')) {
      const withoutWww = hostname.substring(4);
      return `${urlObj.protocol}//${withoutWww}${urlObj.pathname}${urlObj.search}${urlObj.hash}`;
    }
    
    // If hostname doesn't have www., try with it
    const withWww = `www.${hostname}`;
    return `${urlObj.protocol}//${withWww}${urlObj.pathname}${urlObj.search}${urlObj.hash}`;
  } catch {
    return null;
  }
}

/**
 * Generate content guidelines suggestions using Google Search and website content
 * Returns bilingual content (English and Spanish) for all AI-extracted fields
 */
async function generateContentGuidelinesSuggestions(
  brandName: string,
  website: string,
  websiteContent: string = '',
  language: string = 'en'
): Promise<Partial<ContentGuidelines>> {
  try {
    console.log('[Brand Setup] Generating bilingual content guidelines suggestions for:', brandName, 'primary language:', language);

    // Build prompt for AI to generate bilingual, brand-specific suggestions
    const prompt = `You are a brand strategist analyzing ${brandName} (${website}) to define their content guidelines.

IMPORTANT: You must provide ALL content in BOTH English AND Spanish.

${websiteContent ? `WEBSITE CONTENT (from Firecrawl):
${websiteContent}

` : ''}Use Google Search to find additional information about ${brandName}:
- Their actual brand voice and communication style (how they write, speak, present themselves)
- Their real target audience and customer base (who actually uses their products/services)
- Their industry positioning and market segment
- Their content strategy, messaging, and values
- Any brand guidelines, communication rules, or topics they emphasize/avoid

CRITICAL: Generate suggestions that are SPECIFIC to this brand, not generic. Base your suggestions on:
1. The actual content and messaging from their website
2. Real information about their business from Google Search
3. Their industry, market position, and customer base
4. Their actual communication style and brand personality

Return ONLY a valid JSON object with no markdown formatting. Each field must have BOTH "en" (English) and "es" (Spanish) versions:
{
  "mainGoals": {
    "en": ["array of 2-5 specific main goals IN ENGLISH (e.g., 'Increase brand awareness', 'Drive website traffic', 'Generate leads', 'Build community', 'Educate audience')"],
    "es": ["array of 2-5 specific main goals IN SPANISH (e.g., 'Aumentar el reconocimiento de marca', 'Generar tráfico al sitio web', 'Generar leads', 'Construir comunidad', 'Educar a la audiencia')"]
  },
  "toneOfVoice": {
    "en": ["array of 2-5 specific tone descriptors IN ENGLISH that accurately reflect this brand's actual communication style"],
    "es": ["array of 2-5 specific tone descriptors IN SPANISH that accurately reflect this brand's actual communication style"]
  },
  "targetAudience": {
    "en": ["array of 2-5 specific audience segments IN ENGLISH that actually match this brand's real customers/users"],
    "es": ["array of 2-5 specific audience segments IN SPANISH that actually match this brand's real customers/users"]
  },
  "additionalGuidance": {
    "en": "CATCH-ALL field IN ENGLISH for any important brand guidance not already captured. Write 2-4 sentences with concrete, actionable guidance. Leave empty string if nothing specific.",
    "es": "CATCH-ALL field IN SPANISH for any important brand guidance not already captured. Write 2-4 sentences with concrete, actionable guidance. Leave empty string if nothing specific."
  }
}

IMPORTANT REQUIREMENTS:
- EVERY field MUST have both "en" and "es" keys with equivalent content in each language
- The Spanish translations should be natural, not literal translations - adapt to how a native Spanish speaker would phrase it
- mainGoals: Analyze their business model, industry, and website content to determine their PRIMARY social media objectives
- toneOfVoice: Use descriptors that match their ACTUAL voice from the website and research
- targetAudience: Use SPECIFIC segments that match their REAL customers
- additionalGuidance: Important brand-specific guidance NOT already captured in the other fields. Look for: brand nuances, content rules, topics to avoid, communication preferences, industry sensitivities
- Be specific and brand-appropriate, not generic
- Return ONLY valid JSON, no explanations or markdown`;

    // Initialize Vertex AI model with Google Search
    const systemInstruction = buildBaseSystemInstruction({
      includeWebSearch: true,
      includeBrandSearch: false,
    });
    
    const model = getVertexAIModel(TEXT_MODEL, systemInstruction);
    const tools = buildToolsForGeneration({
      enableGoogleSearch: true,
      enableVertexAISearch: false,
    });
    
    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts: [{ text: prompt }],
      }],
      generationConfig: {
        temperature: 0.7,
        topP: 0.95,
        maxOutputTokens: 4096, // Increased from 2048 to allow longer responses
        responseMimeType: 'application/json', // Force JSON response
      },
      tools,
      // Use MINIMAL thinking for faster responses
      // Gemini 3 Flash has thinking enabled by default at HIGH level
      thinkingConfig: {
        thinkingLevel: 'MINIMAL',
      },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    
    console.log('[Brand Setup] AI response structure:', {
      hasResponse: !!result.response,
      hasCandidates: !!result.response?.candidates,
      candidatesLength: result.response?.candidates?.length || 0,
      firstCandidate: result.response?.candidates?.[0] ? {
        hasContent: !!result.response.candidates[0].content,
        hasParts: !!result.response.candidates[0].content?.parts,
        partsLength: result.response.candidates[0].content?.parts?.length || 0,
        finishReason: result.response.candidates[0].finishReason,
      } : null,
    });
    
    // Check for finish reason to detect truncation
    const finishReason = result.response.candidates?.[0]?.finishReason;
    if (finishReason && finishReason !== 'STOP') {
      console.warn('[Brand Setup] Response may be incomplete. Finish reason:', finishReason);
      
      // If truncated due to max tokens, log warning but continue
      if (finishReason === 'MAX_TOKENS' || finishReason === 'SAFETY') {
        console.warn('[Brand Setup] Response was truncated or filtered. Returning empty suggestions.');
        return {};
      }
    }
    
    const responseText = result.response.candidates?.[0]?.content?.parts?.[0]?.text || '';
    
    if (!responseText) {
      console.warn('[Brand Setup] No response from AI for content guidelines');
      console.warn('[Brand Setup] Finish reason:', finishReason);
      
      // Check for safety ratings
      const safetyRatings = result.response.candidates?.[0]?.safetyRatings;
      if (safetyRatings && safetyRatings.length > 0) {
        console.warn('[Brand Setup] Safety ratings:', safetyRatings);
      }
      
      return {};
    }
    
    console.log('[Brand Setup] Raw AI response text length:', responseText.length);
    console.log('[Brand Setup] Raw AI response text (first 500 chars):', responseText.substring(0, 500));
    
    // Parse JSON from response (may have markdown code blocks)
    let jsonText = responseText.trim();
    
    // Remove markdown code blocks if present
    if (jsonText.startsWith('```')) {
      const lines = jsonText.split('\n');
      const startIndex = lines.findIndex(line => line.includes('```'));
      const endIndex = lines.findIndex((line, idx) => idx > startIndex && line.includes('```'));
      
      if (startIndex !== -1 && endIndex !== -1) {
        jsonText = lines.slice(startIndex + 1, endIndex).join('\n');
        console.log('[Brand Setup] Extracted JSON from markdown code block');
      }
    }
    
    // Try to extract JSON object if wrapped in text (use non-greedy match)
    const jsonMatch = jsonText.match(/\{[\s\S]*?\}(?=\s*$)/);
    if (jsonMatch) {
      jsonText = jsonMatch[0];
      console.log('[Brand Setup] Extracted JSON from text wrapper');
    }
    
    // Validate JSON is complete before parsing
    if (!jsonText.trim().endsWith('}')) {
      console.error('[Brand Setup] JSON appears incomplete (does not end with })');
      console.error('[Brand Setup] Incomplete JSON text:', jsonText);
      console.warn('[Brand Setup] Response was likely truncated. Skipping content guidelines suggestions.');
      return {};
    }
    
    let suggestions: Partial<ContentGuidelines> = {};
    try {
      suggestions = JSON.parse(jsonText) as Partial<ContentGuidelines>;
      
      console.log('[Brand Setup] Successfully parsed JSON:', {
        hasMainGoals: !!suggestions.mainGoals && Array.isArray(suggestions.mainGoals) && suggestions.mainGoals.length > 0,
        hasToneOfVoice: !!suggestions.toneOfVoice && Array.isArray(suggestions.toneOfVoice) && suggestions.toneOfVoice.length > 0,
        hasTargetAudience: !!suggestions.targetAudience && Array.isArray(suggestions.targetAudience) && suggestions.targetAudience.length > 0,
        hasAdditionalGuidance: !!suggestions.additionalGuidance,
        mainGoalsCount: Array.isArray(suggestions.mainGoals) ? suggestions.mainGoals.length : 0,
        toneOfVoiceCount: Array.isArray(suggestions.toneOfVoice) ? suggestions.toneOfVoice.length : 0,
        targetAudienceCount: Array.isArray(suggestions.targetAudience) ? suggestions.targetAudience.length : 0,
      });
    } catch (parseError) {
      console.error('[Brand Setup] Failed to parse JSON:', parseError);
      console.error('[Brand Setup] JSON text that failed to parse (first 1000 chars):', jsonText.substring(0, 1000));
      console.error('[Brand Setup] JSON text length:', jsonText.length);
      return {};
    }
    
    console.log('[Brand Setup] Generated content guidelines suggestions:', suggestions);
    
    return suggestions;
  } catch (error) {
    console.error('[Brand Setup] Error generating content guidelines suggestions:', error);
    // Return empty object on error - user can fill manually
    return {};
  }
}

/**
 * Extract branding information from website using Firecrawl
 */
async function extractQuickBrandingFromWebsite(url: string): Promise<QuickBrandingInfo> {
  const firecrawl = getFirecrawl();
  
  console.log('[Brand Setup] Scraping website:', url);
  
  
  try {
    const scrapeResult = await withRetry(
      async () => {
        return await withTimeout(
          firecrawl.scrape(url, {
            formats: ['branding', 'markdown'], // Get both branding and markdown content
            onlyMainContent: true,
          }) as Promise<{ branding?: QuickBrandingInfo; markdown?: string; content?: string }>,
          30000,
          'Firecrawl scrape timeout'
        );
      },
      {
        maxRetries: 1,
        operation: 'quick-branding-scrape'
      }
    );
    
    
    if (!scrapeResult?.branding) {
      console.warn('[Brand Setup] No branding data returned from scrape');
      return {
        logo: undefined,
        colors: undefined,
        brandName: undefined,
      };
    }

    const branding = scrapeResult.branding;
    
    // Extract markdown content and add it to branding data
    const websiteContent = (scrapeResult.markdown || scrapeResult.content || '').substring(0, 8000);
    console.log('[Brand Setup] Extracted website content:', websiteContent.length, 'chars');
    
    // Extract logo URL - Firecrawl may return it in branding.logo OR branding.images.logo
    let logoUrl = branding.logo || branding.images?.logo;
    
    if (logoUrl) {
      const isValid = isValidBrandLogo(logoUrl);
      if (!isValid) {
        console.log('[Brand Setup] Logo URL rejected:', logoUrl);
        logoUrl = undefined;
      } else {
        console.log('[Brand Setup] Logo URL accepted:', logoUrl);
      }
    } else {
      console.log('[Brand Setup] No logo found in branding data');
    }
    
    // Normalize logo to top-level property
    branding.logo = logoUrl;
    
    // Extract typography if available
    const typography = branding.typography;
    console.log('[Brand Setup] Typography data:', typography);
    
    
    return {
      logo: branding.logo,
      colors: branding.colors,
      typography: typography,
      brandName: branding.brandName,
      websiteContent: websiteContent, // Include the markdown content
    };
  } catch (error: unknown) {
    console.error('[Brand Setup] Extraction error:', error);
    
    
    // If DNS resolution failed, try alternate URL format (with/without www.)
    if (isDnsResolutionError(error)) {
      const alternateUrl = getAlternateUrl(url);
      if (alternateUrl && alternateUrl !== url) {
        console.log('[Brand Setup] DNS resolution failed, trying alternate URL:', alternateUrl);
        
        try {
          const alternateScrapeResult = await withRetry(
            async () => {
              return await withTimeout(
                firecrawl.scrape(alternateUrl, {
                  formats: ['branding', 'markdown'], // Also get markdown for alternate URL
                }) as Promise<{ branding?: QuickBrandingInfo; markdown?: string; content?: string }>,
                30000,
                'Firecrawl scrape timeout'
              );
            },
            {
              maxRetries: 1,
              operation: 'alternate-url-scrape'
            }
          );
          
          
          if (alternateScrapeResult?.branding) {
            const branding = alternateScrapeResult.branding;
            
            // Extract logo URL from alternate scrape - check both locations
            let logoUrl = branding.logo || branding.images?.logo;
            if (logoUrl) {
              const isValid = isValidBrandLogo(logoUrl);
              if (!isValid) {
                console.log('[Brand Setup] Logo URL rejected from alternate URL:', logoUrl);
                logoUrl = undefined;
              } else {
                console.log('[Brand Setup] Logo URL accepted from alternate URL:', logoUrl);
              }
            }
            
            const altWebsiteContent = (alternateScrapeResult.markdown || alternateScrapeResult.content || '').substring(0, 8000);
            console.log('[Brand Setup] Extracted website content from alternate URL:', altWebsiteContent.length, 'chars');
            
            return {
              logo: logoUrl,
              colors: branding.colors,
              typography: branding.typography,
              brandName: branding.brandName,
              websiteContent: altWebsiteContent,
            };
          }
        } catch (alternateError) {
          console.error('[Brand Setup] Alternate URL also failed:', alternateError);
        }
      }
    }
    
    if (isInsufficientCreditsError(error)) {
      throw error;
    }
    
    return {
      logo: undefined,
      colors: undefined,
      brandName: undefined,
    };
  }
}

/**
 * Initialize brand setup - extracts brand data from website
 * POST /api/workspace/[workspaceId]/brand-setup/initialize
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params;
    
    // Verify authentication and subscription
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response
    }
    const userId = authResult.userId;

    // Get the workspace to verify ownership
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    const workspaceData = workspaceDoc.data();
    
    // Check if user is owner or admin
    const isOwner = workspaceData?.ownerId === userId;
    const memberDetails = workspaceData?.memberDetails || [];
    const userMember = memberDetails.find((m: { userId: string; role: string }) => m.userId === userId);
    const isAdmin = userMember?.role === 'admin';

    if (!isOwner && !isAdmin) {
      return NextResponse.json(
        { error: 'Only workspace owners and admins can initialize brand setup' },
        { status: 403 }
      );
    }

    // Get website from brand DNA
    const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
    const brandDnaDoc = await brandDnaRef.get();
    
    if (!brandDnaDoc.exists) {
      return NextResponse.json(
        { error: 'Brand DNA not found' },
        { status: 404 }
      );
    }

    const brandDna = brandDnaDoc.data();
    const website = brandDna?.brandIdentity?.website;

    if (!website) {
      return NextResponse.json(
        { error: 'Website not found in brand DNA' },
        { status: 400 }
      );
    }

    // Check if FIRECRAWL_API_KEY is available
    if (!process.env.FIRECRAWL_API_KEY) {
      return NextResponse.json(
        { error: 'Brand extraction service is not configured' },
        { status: 500 }
      );
    }

    let normalizedWebsite: string;
    try {
      normalizedWebsite = normalizeUrl(website);
      new URL(normalizedWebsite);
    } catch {
      return NextResponse.json(
        { error: 'Invalid website URL format' },
        { status: 400 }
      );
    }

    console.log(`🚀 Brand setup initialization for workspace ${workspaceId}: ${normalizedWebsite}`);

    const startTime = Date.now();
    
    // Extract brand data (website mapping happens later via intelligent-map-website)
    const extractedBranding = await extractQuickBrandingFromWebsite(normalizedWebsite);
    
    const duration = Date.now() - startTime;
    
    console.log(`[Brand Setup] Extraction completed in ${(duration / 1000).toFixed(2)}s`);
    
    const hasAnyData = 
      extractedBranding.logo ||
      extractedBranding.colors?.primary ||
      extractedBranding.brandName;
    
    if (!hasAnyData) {
      return NextResponse.json(
        { 
          error: 'Unable to extract branding from website',
          suggestion: 'You can manually add your brand information later'
        },
        { status: 422 }
      );
    }

    // Save logo to media library if extracted
    if (extractedBranding.logo && userId) {
      console.log('[Brand Setup] Saving logo to media library...');
      const savedLogoUrl = await saveLogoToMediaLibrary(
        extractedBranding.logo,
        workspaceId,
        userId
      );
      
      if (savedLogoUrl) {
        extractedBranding.logo = savedLogoUrl;
        console.log('[Brand Setup] Logo URL updated to media library URL');
      }
    }

    // Restructure data to match ExtractedBrandData interface
    const { brandName: initialBrandName, websiteContent, ...brandingOnly } = extractedBranding;
    let brandName = initialBrandName;
    
    // Use fallback if brandName not extracted from website
    if (!brandName) {
      brandName = getBrandNameFromDomain(normalizedWebsite);
      console.log('[Brand Setup] Using fallback brand name from domain:', brandName);
    }
    
    // Clean up brandingOnly to remove undefined values (don't include websiteContent in branding response)
    const cleanBrandingOnly: Record<string, unknown> = {};
    if (brandingOnly.logo) cleanBrandingOnly.logo = brandingOnly.logo;
    if (brandingOnly.colors) cleanBrandingOnly.colors = brandingOnly.colors;
    if (brandingOnly.typography) cleanBrandingOnly.typography = brandingOnly.typography;
    
    
    // Only include brandData if we have brandName
    const brandData = brandName ? {
      brandName: brandName,
    } : undefined;
    
    // Get user's language preference from Accept-Language header
    // Parse Accept-Language header and match against SUPPORTED_LANGUAGES
    const acceptLanguage = request.headers.get('accept-language') || 'en';
    const supportedCodes = SUPPORTED_LANGUAGES.map(lang => lang.code);

    // Parse Accept-Language header (e.g., "es-ES,es;q=0.9,en;q=0.8")
    const parsedLanguages = acceptLanguage.split(',').map(lang => {
      const [code] = lang.trim().split(';');
      return code.trim().toLowerCase();
    });

    // Find first matching supported language (check both full code like 'es-ES' and base code like 'es')
    let detectedLanguage = 'en'; // Default to English
    for (const langCode of parsedLanguages) {
      // Try exact match first
      if (supportedCodes.includes(langCode)) {
        detectedLanguage = langCode;
        break;
      }
      // Try base language (e.g., 'es' from 'es-ES')
      const baseLang = langCode.split('-')[0];
      if (supportedCodes.includes(baseLang)) {
        detectedLanguage = baseLang;
        break;
      }
    }

    console.log('[Brand Setup] Detected language from Accept-Language:', detectedLanguage);
    const userLanguage = detectedLanguage;
    
    // Generate content guidelines suggestions
    let contentGuidelinesSuggestions: Partial<ContentGuidelines> = {};
    if (brandName && normalizedWebsite) {
      try {
        console.log('[Brand Setup] Generating content guidelines suggestions...', {
          brandName,
          website: normalizedWebsite,
          websiteContentLength: websiteContent?.length || 0,
          language: userLanguage,
        });
        contentGuidelinesSuggestions = await generateContentGuidelinesSuggestions(
          brandName,
          normalizedWebsite,
          websiteContent || '',
          userLanguage
        );
        console.log('[Brand Setup] Content guidelines suggestions generated:', {
          hasMainGoals: !!contentGuidelinesSuggestions.mainGoals && Array.isArray(contentGuidelinesSuggestions.mainGoals) && contentGuidelinesSuggestions.mainGoals.length > 0,
          hasToneOfVoice: !!contentGuidelinesSuggestions.toneOfVoice && Array.isArray(contentGuidelinesSuggestions.toneOfVoice) && contentGuidelinesSuggestions.toneOfVoice.length > 0,
          hasTargetAudience: !!contentGuidelinesSuggestions.targetAudience && Array.isArray(contentGuidelinesSuggestions.targetAudience) && contentGuidelinesSuggestions.targetAudience.length > 0,
          hasAdditionalGuidance: !!contentGuidelinesSuggestions.additionalGuidance,
          mainGoals: contentGuidelinesSuggestions.mainGoals,
          toneOfVoice: contentGuidelinesSuggestions.toneOfVoice,
          targetAudience: contentGuidelinesSuggestions.targetAudience,
          additionalGuidance: contentGuidelinesSuggestions.additionalGuidance,
        });
      } catch (error) {
        console.error('[Brand Setup] Error generating content guidelines suggestions:', error);
        if (error instanceof Error) {
          console.error('[Brand Setup] Error stack:', error.stack);
        }
        // Continue without suggestions - user can fill manually
      }
    } else {
      console.warn('[Brand Setup] Skipping content guidelines generation:', {
        hasBrandName: !!brandName,
        hasWebsite: !!normalizedWebsite,
      });
    }
    
    // Save extracted brand data to Brand DNA for later retrieval
    try {
      const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
      const updateData: Record<string, unknown> = {
        updatedAt: admin.firestore.Timestamp.now(),
      };
      
      // Save branding data if we have any (already cleaned above)
      if (cleanBrandingOnly && Object.keys(cleanBrandingOnly).length > 0) {
        updateData['brandIdentity.branding'] = cleanBrandingOnly;
      }
      
      if (brandName) {
        updateData['brandIdentity.brandName'] = brandName;
      }
      
      // Save content guidelines suggestions (prepopulated, user will confirm/edit)
      if (contentGuidelinesSuggestions && Object.keys(contentGuidelinesSuggestions).length > 0) {
        // Validate and clean the content guidelines before saving
        // Supports both bilingual format { en: [...], es: [...] } and legacy format [...]
        const cleanedGuidelines: Partial<ContentGuidelines> = {};

        // Helper to clean bilingual array
        const cleanBilingualArray = (value: unknown): { en: string[]; es: string[] } | string[] | undefined => {
          // Check if it's bilingual format
          if (value && typeof value === 'object' && !Array.isArray(value) && 'en' in value && 'es' in value) {
            const bilingual = value as { en: unknown; es: unknown };
            const en = Array.isArray(bilingual.en) ? bilingual.en.filter((v: unknown) => v && typeof v === 'string' && (v as string).trim().length > 0) as string[] : [];
            const es = Array.isArray(bilingual.es) ? bilingual.es.filter((v: unknown) => v && typeof v === 'string' && (v as string).trim().length > 0) as string[] : [];
            if (en.length > 0 || es.length > 0) {
              return { en, es };
            }
            return undefined;
          }
          // Legacy array format
          if (Array.isArray(value)) {
            const cleaned = value.filter((v: unknown) => v && typeof v === 'string' && (v as string).trim().length > 0) as string[];
            return cleaned.length > 0 ? cleaned : undefined;
          }
          return undefined;
        };

        // Helper to clean bilingual string
        const cleanBilingualString = (value: unknown): { en: string; es: string } | string | undefined => {
          // Check if it's bilingual format
          if (value && typeof value === 'object' && 'en' in value && 'es' in value) {
            const bilingual = value as { en: unknown; es: unknown };
            const en = typeof bilingual.en === 'string' ? bilingual.en.trim() : '';
            const es = typeof bilingual.es === 'string' ? bilingual.es.trim() : '';
            if (en.length > 0 || es.length > 0) {
              return { en, es };
            }
            return undefined;
          }
          // Legacy string format
          if (typeof value === 'string' && value.trim().length > 0) {
            return value.trim();
          }
          return undefined;
        };

        const cleanedMainGoals = cleanBilingualArray(contentGuidelinesSuggestions.mainGoals);
        if (cleanedMainGoals) {
          cleanedGuidelines.mainGoals = cleanedMainGoals;
        }

        const cleanedToneOfVoice = cleanBilingualArray(contentGuidelinesSuggestions.toneOfVoice);
        if (cleanedToneOfVoice) {
          cleanedGuidelines.toneOfVoice = cleanedToneOfVoice;
        }

        const cleanedTargetAudience = cleanBilingualArray(contentGuidelinesSuggestions.targetAudience);
        if (cleanedTargetAudience) {
          cleanedGuidelines.targetAudience = cleanedTargetAudience;
        }

        const cleanedAdditionalGuidance = cleanBilingualString(contentGuidelinesSuggestions.additionalGuidance);
        if (cleanedAdditionalGuidance) {
          cleanedGuidelines.additionalGuidance = cleanedAdditionalGuidance;
        }

        // Always save the detected language
        cleanedGuidelines.language = detectedLanguage;

        if (Object.keys(cleanedGuidelines).length > 0) {
          updateData['contentGuidelines'] = cleanedGuidelines;
          console.log('[Brand Setup] Saving cleaned content guidelines:', cleanedGuidelines);
        } else {
          console.warn('[Brand Setup] Content guidelines suggestions were empty after cleaning, not saving');
        }
      } else {
        // Even if no content guidelines suggestions, save the detected language
        updateData['contentGuidelines'] = { language: detectedLanguage };
        console.log('[Brand Setup] Saving detected language to content guidelines:', detectedLanguage);
      }
      
      // Only save if we have data to save
      if (Object.keys(updateData).length > 1) { // More than just updatedAt
        // Use update() instead of set() for dot notation field paths
        // update() is designed to work with dot notation, set() with merge doesn't handle it properly
        await brandDnaRef.update(updateData);
        console.log('[Brand Setup] Saved extracted data to Brand DNA');
      } else {
        console.log('[Brand Setup] No data to save to Brand DNA');
      }
    } catch (error) {
      console.error('[Brand Setup] Error saving to Brand DNA:', error);
      // Continue anyway - client can still use the returned data
    }
    
    // Include detected language in suggestions response
    const suggestionsWithLanguage = {
      ...contentGuidelinesSuggestions,
      language: detectedLanguage,
    };

    return NextResponse.json({
      success: true,
      data: {
        branding: cleanBrandingOnly, // logo, colors, typography (cleaned, no undefined values)
        ...(brandData ? { brandData } : {}),
        contentGuidelinesSuggestions: suggestionsWithLanguage,
      },
      extractionTime: duration,
    });
  } catch (error) {
    console.error('[Brand Setup] Error:', error);
    
    const errorResponse = handleExtractionError(error);
    return NextResponse.json(
      { 
        error: errorResponse.error,
        suggestion: errorResponse.suggestion
      },
      { status: errorResponse.status }
    );
  }
}

