import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getAdminDb, admin, initializeAdmin } from '@/lib/firebase-admin';
import { Timestamp, FieldValue } from 'firebase-admin/firestore';
import { getConfig } from '@/lib/config';
import type { BrandExtractionTaskPayload } from '@/services/cloud-tasks-service';
import type { ContentGuidelines } from '@/types/database';
import { resolveBilingualArray, resolveBilingualString } from '@/types/database';
import {
  getFirecrawl,
  withTimeout,
  withRetry,
  normalizeUrl,
  isInsufficientCreditsError,
} from '@/app/api/ai/brand/extract/shared';
import { VertexAI, HarmCategory, HarmBlockThreshold } from '@google-cloud/vertexai';

const adminDb = getAdminDb();

// Social media domains to filter from logos
const SOCIAL_MEDIA_KEYWORDS = [
  'linkedin', 'facebook', 'twitter', 'x.com', 'instagram',
  'youtube', 'tiktok', 'pinterest', 'threads',
  'snapchat', 'whatsapp', 'telegram', 'slack',
];

/**
 * Verify request is from Cloud Tasks
 */
function verifyCloudTasksRequest(): boolean {
  const headersList = headers();
  const taskName = headersList.get('X-CloudTasks-TaskName');
  const queueName = headersList.get('X-CloudTasks-QueueName');
  return !!(taskName && queueName);
}

/**
 * Check if logo URL is a valid brand logo (not a social media logo)
 */
function isValidBrandLogo(logoUrl: string | undefined): boolean {
  if (!logoUrl) return false;
  try {
    const logoUrlLower = logoUrl.toLowerCase();
    const logoUrlObj = new URL(logoUrl);
    const logoDomain = logoUrlObj.hostname.replace(/^www\./, '').toLowerCase();
    return !SOCIAL_MEDIA_KEYWORDS.some(keyword =>
      logoDomain.includes(keyword) || logoUrlLower.includes(keyword)
    );
  } catch {
    return true; // Accept if can't parse
  }
}

/**
 * Extract brand name from domain without TLD
 */
function getBrandNameFromDomain(websiteUrl: string): string {
  try {
    const url = new URL(websiteUrl.startsWith('http') ? websiteUrl : `https://${websiteUrl}`);
    const hostname = url.hostname.replace(/^www\./, '');
    const parts = hostname.split('.');
    const domainName = parts.length > 1 ? parts[0] : parts[0];
    return domainName.charAt(0).toUpperCase() + domainName.slice(1);
  } catch {
    return '';
  }
}

// Vertex AI model name
const TEXT_MODEL = process.env.TEXT_MODEL || 'gemini-2.5-flash';

// Vertex AI instance (lazy initialization)
let vertexAIInstance: VertexAI | null = null;

function getVertexAI(): VertexAI {
  if (!vertexAIInstance) {
    const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT
      || process.env.NEXT_PUBLIC_PROJECT_ID
      || 'antwork-app-dev-01';
    vertexAIInstance = new VertexAI({
      project: PROJECT_ID,
      location: 'global',
      apiEndpoint: 'aiplatform.googleapis.com',
    });
  }
  return vertexAIInstance;
}

/**
 * Generate content guidelines suggestions using Vertex AI with Google Search
 */
async function generateContentGuidelinesSuggestions(
  brandName: string,
  website: string,
  websiteContent: string = '',
): Promise<Partial<ContentGuidelines>> {
  try {
    console.log('[Brand Task] Generating content guidelines for:', brandName);

    const prompt = `You are a brand strategist analyzing ${brandName} (${website}) to define their content guidelines.

IMPORTANT: You must provide ALL content in BOTH English AND Spanish.

${websiteContent ? `WEBSITE CONTENT:
${websiteContent.substring(0, 6000)}

` : ''}Use Google Search to find additional information about ${brandName}:
- Their actual brand voice and communication style
- Their real target audience and customer base
- Their industry positioning and market segment
- Their content strategy, messaging, and values

CRITICAL: Generate suggestions that are SPECIFIC to this brand, not generic.

Return ONLY a valid JSON object with no markdown formatting:
{
  "mainGoals": {
    "en": ["2-5 specific main goals IN ENGLISH"],
    "es": ["2-5 specific main goals IN SPANISH"]
  },
  "toneOfVoice": {
    "en": ["2-5 tone descriptors IN ENGLISH"],
    "es": ["2-5 tone descriptors IN SPANISH"]
  },
  "targetAudience": {
    "en": ["2-5 audience segments IN ENGLISH"],
    "es": ["2-5 audience segments IN SPANISH"]
  },
  "additionalGuidance": {
    "en": "Important brand guidance IN ENGLISH (2-4 sentences or empty string)",
    "es": "Important brand guidance IN SPANISH (2-4 sentences or empty string)"
  }
}`;

    const vertexAI = getVertexAI();
    const model = vertexAI.getGenerativeModel({
      model: TEXT_MODEL,
      safetySettings: [
        { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
        { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
        { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
        { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
      ],
      systemInstruction: {
        role: 'system',
        parts: [{ text: 'You are a brand strategist. Use Google Search to find current information. Return only valid JSON with no markdown.' }],
      },
    });

    // Retry with exponential backoff for rate limit (429) errors
    let result;
    const maxRetries = 3;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        result = await model.generateContent({
          contents: [{
            role: 'user',
            parts: [{ text: prompt }],
          }],
          generationConfig: {
            temperature: 0.7,
            topP: 0.95,
            maxOutputTokens: 4096,
          },
          tools: [{ google_search: {} }],
          thinkingConfig: {
            thinkingLevel: 'MINIMAL',
          },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);
        break; // Success, exit retry loop
      } catch (aiError: unknown) {
        const isRateLimit = aiError instanceof Error && (
          aiError.message?.includes('429') ||
          aiError.message?.includes('RESOURCE_EXHAUSTED') ||
          (aiError as { code?: number }).code === 429
        );
        if (isRateLimit && attempt < maxRetries) {
          const delay = Math.pow(2, attempt) * 5000; // 10s, 20s, 40s
          console.warn(`[Brand Task] Rate limited (429) on attempt ${attempt}/${maxRetries}, retrying in ${delay / 1000}s...`);
          await new Promise(resolve => setTimeout(resolve, delay));
        } else {
          throw aiError; // Non-retryable or last attempt
        }
      }
    }

    const responseText = result?.response?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    if (!responseText) {
      console.warn('[Brand Task] No response from AI for content guidelines');
      return {};
    }

    // Parse JSON from response
    let jsonText = responseText.trim();
    const codeBlockMatch = jsonText.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (codeBlockMatch) {
      jsonText = codeBlockMatch[1].trim();
    }

    const firstBrace = jsonText.indexOf('{');
    const lastBrace = jsonText.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      jsonText = jsonText.substring(firstBrace, lastBrace + 1);
    }

    if (!jsonText.startsWith('{') || !jsonText.endsWith('}')) {
      console.error('[Brand Task] Could not extract valid JSON');
      return {};
    }

    const suggestions = JSON.parse(jsonText) as Partial<ContentGuidelines>;
    console.log('[Brand Task] Generated content guidelines successfully');
    return suggestions;
  } catch (error) {
    console.error('[Brand Task] Error generating content guidelines:', error);
    return {};
  }
}

/**
 * Download logo and save to workspace media library
 */
async function saveLogoToMediaLibrary(
  logoUrl: string,
  workspaceId: string,
  userId: string
): Promise<string | null> {
  try {
    console.log('[Brand Task] Downloading logo from:', logoUrl);

    const response = await withRetry(
      async () => {
        const res = await withTimeout(fetch(logoUrl), 15000, 'Logo download');
        if (!res.ok) throw new Error(`Failed to download logo: ${res.status}`);
        return res;
      },
      { maxRetries: 2, initialDelay: 1000, maxDelay: 3000, operation: 'Logo download' }
    );

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Validate buffer size (10MB max, 100 bytes min)
    if (buffer.length > 10 * 1024 * 1024 || buffer.length < 100) {
      console.warn('[Brand Task] Invalid logo file size:', buffer.length);
      return null;
    }

    const contentType = response.headers.get('content-type') || 'image/png';
    const urlPath = new URL(logoUrl).pathname;
    const extension = urlPath.match(/\.(jpg|jpeg|png|gif|webp|svg)$/i)?.[1] || 'png';
    const fileName = `logo-${Date.now()}.${extension}`;
    const storagePath = `workspaces/${workspaceId}/media/${fileName}`;

    initializeAdmin();
    const config = getConfig();
    const bucket = admin.storage().bucket(config.firebase.storageBucket);
    const file = bucket.file(storagePath);

    await file.save(buffer, { metadata: { contentType } });

    const encodedPath = encodeURIComponent(storagePath);
    const downloadUrl = `https://firebasestorage.googleapis.com/v0/b/${config.firebase.storageBucket}/o/${encodedPath}?alt=media`;

    // Save to media collection
    await adminDb.collection('media').add({
      workspaceId,
      url: downloadUrl,
      name: fileName,
      type: 'image',
      size: buffer.length,
      uploadedAt: new Date(),
      uploadedBy: userId,
      usedInPosts: 0,
      tags: ['brand-extraction', 'logo'],
    });

    console.log('[Brand Task] Logo saved to media library:', downloadUrl);
    return downloadUrl;
  } catch (error) {
    console.error('[Brand Task] Error saving logo:', error);
    return null;
  }
}

// ── Sample Post Generation (runs at end of brand extraction) ──

const SAMPLE_POST_CONFIGS = [
  {
    goal: 'Introduce the brand',
    promptTheme: 'Write a compelling introductory post. Use the brand\'s actual name, website, tagline, and mission. Explain what makes this brand unique and why the target audience should follow. Reference real brand details — do NOT be generic.',
  },
  {
    goal: 'Share value & expertise',
    promptTheme: 'Share a valuable tip, insight, or piece of expertise directly related to the brand\'s industry and offerings. Use the brand\'s content themes and key messages as inspiration. Make it actionable and demonstrate real authority in the field.',
  },
  {
    goal: 'Engage the audience',
    promptTheme: 'Write an engaging post that sparks conversation with the target audience. Reference the brand\'s industry, products, or services. Ask a relevant question or share a bold take that invites discussion. Make it feel personal and authentic to the brand voice.',
  },
];

// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function generateSamplePosts(
  workspaceId: string,
  userId: string,
  brandName: string,
  website: string,
  contentGuidelines: Partial<ContentGuidelines>,
  lang: string,
): Promise<number> {
  try {
    console.log(`[Brand Task] Generating sample posts for workspace ${workspaceId}`);

    const mainGoals = resolveBilingualArray(contentGuidelines.mainGoals, lang);
    const toneOfVoice = resolveBilingualArray(contentGuidelines.toneOfVoice, lang);
    const targetAudience = resolveBilingualArray(contentGuidelines.targetAudience, lang);
    const additionalGuidance = resolveBilingualString(contentGuidelines.additionalGuidance, lang);

    const brandContext = [
      `Brand Name: ${brandName}`,
      website ? `Website: ${website}` : '',
      mainGoals.length > 0 ? `Main Goals: ${mainGoals.join(', ')}` : '',
      toneOfVoice.length > 0 ? `Tone of Voice: ${toneOfVoice.join(', ')}` : '',
      targetAudience.length > 0 ? `Target Audience: ${targetAudience.join(', ')}` : '',
      additionalGuidance ? `Additional Guidelines: ${additionalGuidance}` : '',
    ].filter(Boolean).join('\n');

    const vertexAI = getVertexAI();

    const generatePost = async (config: typeof SAMPLE_POST_CONFIGS[number]) => {
      const model = vertexAI.getGenerativeModel({
        model: TEXT_MODEL,
        safetySettings: [
          { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
          { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
          { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
          { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
        ],
      });

      const prompt = `You are creating a sample social media post for the brand "${brandName}".

=== BRAND DATA (USE ALL OF THIS) ===
${brandContext}

=== TASK ===
Goal: ${config.goal}
${config.promptTheme}

=== RULES ===
- You MUST use the brand's actual data above (name, goals, audience). Do NOT write generic content.
- Match the brand's tone of voice exactly.
- The post should work well across common social platforms (LinkedIn, X/Twitter, Instagram, Facebook).
- CRITICAL LENGTH RULE: The ENTIRE post must be between 150 and 400 characters total. Do NOT exceed 400 characters. The post MUST end with a complete sentence and proper punctuation. NEVER cut off mid-sentence.
- ${lang === 'es' ? 'Write the post in Spanish.' : 'Write the post in English.'}
- Output ONLY the post text, nothing else. No markdown formatting (no *bold*, no _italic_, no **text**), no labels, no quotes, no hashtags unless the brand guidelines specify them.`;

      const result = await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 1024,
          topP: 0.9,
        },
      });

      let text = result.response?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
      if (text && !/[.!?]$/.test(text)) {
        const lastSentenceEnd = Math.max(text.lastIndexOf('.'), text.lastIndexOf('!'), text.lastIndexOf('?'));
        if (lastSentenceEnd > text.length * 0.5) {
          text = text.substring(0, lastSentenceEnd + 1);
        }
      }
      return { text, goal: config.goal };
    };

    const results = await Promise.allSettled(
      SAMPLE_POST_CONFIGS.map((config) => generatePost(config))
    );

    const postsCollection = adminDb.collection('posts');
    let savedCount = 0;

    for (const result of results) {
      if (result.status === 'fulfilled' && result.value.text) {
        await postsCollection.add({
          workspaceId,
          ownerId: userId,
          content: { text: result.value.text },
          scheduledFor: null,
          platforms: [],
          status: 'draft',
          platformTexts: {},
          optimizePerPlatform: false,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          createdBy: userId,
          updatedBy: userId,
          goal: result.value.goal,
          postFocus: result.value.goal,
          source: 'onboarding_sample',
        });
        savedCount++;
      }
    }

    console.log(`[Brand Task] Generated ${savedCount} sample posts for workspace ${workspaceId}`);
    return savedCount;
  } catch (error) {
    console.error('[Brand Task] Error generating sample posts:', error);
    return 0;
  }
}

/**
 * POST /api/tasks/workspace/[workspaceId]/extract-brand
 *
 * Cloud Tasks handler for brand extraction.
 * This endpoint is called by Cloud Tasks, not directly by clients.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const { workspaceId } = await params;
  const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);

  try {
    // Verify Cloud Tasks request
    if (!verifyCloudTasksRequest()) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Tasks' },
        { status: 401 }
      );
    }

    const payload: BrandExtractionTaskPayload = await request.json();
    const { userId, website } = payload;

    if (!userId || !workspaceId || !website) {
      return NextResponse.json(
        { error: 'Missing required fields: userId, workspaceId, and website are required' },
        { status: 400 }
      );
    }

    console.log(`[Brand Task] Starting extraction for workspace ${workspaceId}`);

    // Get current extraction attempt count
    const currentDoc = await brandDnaRef.get();
    const currentAttempt = (currentDoc.data()?.extractionAttempt || 0) + 1;

    // Update status to 'extracting' or 'retrying'
    await brandDnaRef.update({
      extractionStatus: currentAttempt > 1 ? 'retrying' : 'extracting',
      extractionAttempt: currentAttempt,
      extractionStartedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    // Normalize URL
    const normalizedUrl = normalizeUrl(website);

    // Check Firecrawl configuration
    if (!process.env.FIRECRAWL_API_KEY) {
      await brandDnaRef.update({
        extractionStatus: 'failed',
        extractionError: 'Brand extraction service not configured',
        updatedAt: Timestamp.now(),
      });
      return NextResponse.json(
        { error: 'Brand extraction service not configured' },
        { status: 400 }
      );
    }

    // Perform Firecrawl scrape - get both branding and markdown for content guidelines
    const firecrawl = getFirecrawl();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let scrapeResult: any;

    try {
      scrapeResult = await withRetry(
        async () => {
          return await withTimeout(
            firecrawl.scrape(normalizedUrl, {
              formats: ['branding', 'markdown'],
              onlyMainContent: true,
              timeout: 50000, // 50s Firecrawl timeout
            }),
            45000, // 45s overall timeout
            'Brand extraction scrape'
          );
        },
        {
          maxRetries: 1,
          initialDelay: 2000,
          maxDelay: 5000,
          operation: 'Brand extraction scrape',
        }
      );
    } catch (error) {
      console.error('[Brand Task] Firecrawl error:', error);

      if (isInsufficientCreditsError(error)) {
        await brandDnaRef.update({
          extractionStatus: 'failed',
          extractionError: 'Insufficient Firecrawl credits',
          updatedAt: Timestamp.now(),
        });
        // Return 400 for permanent failure - no retry
        return NextResponse.json({ error: 'Insufficient credits' }, { status: 400 });
      }

      // Return 500 for transient errors - Cloud Tasks will retry
      await brandDnaRef.update({
        extractionStatus: 'retrying',
        extractionError: error instanceof Error ? error.message : 'Scrape failed',
        updatedAt: Timestamp.now(),
      });
      return NextResponse.json(
        { error: 'Scrape failed, will retry' },
        { status: 500 }
      );
    }

    // Process results
    const branding = scrapeResult.branding || {};
    const websiteContent = (scrapeResult.markdown || scrapeResult.content || '').substring(0, 8000);

    // Validate and save logo
    let logoUrl: string | undefined;
    const rawLogoUrl = branding.logo || branding.images?.logo;
    if (rawLogoUrl && isValidBrandLogo(rawLogoUrl)) {
      const savedUrl = await saveLogoToMediaLibrary(rawLogoUrl, workspaceId, userId);
      if (savedUrl) {
        logoUrl = savedUrl;
      }
    }

    // Extract brand name from domain
    const brandName = getBrandNameFromDomain(normalizedUrl);

    // Extract typography
    let primaryFont: string | undefined;
    let headingFont: string | undefined;
    if (branding.typography?.fontFamilies) {
      primaryFont = branding.typography.fontFamilies.primary;
      headingFont = branding.typography.fontFamilies.heading;
    } else if (branding.fonts?.length > 0) {
      const firstFont = branding.fonts[0];
      primaryFont = typeof firstFont === 'string' ? firstFont : firstFont?.family;
      if (branding.fonts.length > 1) {
        const secondFont = branding.fonts[1];
        headingFont = typeof secondFont === 'string' ? secondFont : secondFont?.family;
      }
    }

    // Build extracted branding data
    const extractedBranding: Record<string, unknown> = {};

    if (logoUrl) {
      extractedBranding.logo = logoUrl;
    }

    if (branding.colors) {
      extractedBranding.colors = {
        ...(branding.colors.primary && { primary: branding.colors.primary }),
        ...(branding.colors.secondary && { secondary: branding.colors.secondary }),
        ...(branding.colors.accent && { accent: branding.colors.accent }),
        ...(branding.colors.background && { background: branding.colors.background }),
        ...(branding.colors.textPrimary && { textPrimary: branding.colors.textPrimary }),
        ...(branding.colors.textSecondary && { textSecondary: branding.colors.textSecondary }),
      };
    }

    if (primaryFont || headingFont) {
      extractedBranding.typography = {
        fontFamilies: {
          ...(primaryFont && { primary: primaryFont }),
          ...(headingFont && { heading: headingFont }),
        },
      };
    }

    // Check if we got any useful data
    const hasData = logoUrl || branding.colors?.primary || brandName;

    if (!hasData) {
      await brandDnaRef.update({
        extractionStatus: 'failed',
        extractionError: 'Unable to extract branding from website',
        extractionCompletedAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
      // Return 400 for permanent failure - no retry
      return NextResponse.json(
        { error: 'No branding data found' },
        { status: 400 }
      );
    }

    // Update status to show we're now extracting content guidelines (for UI progress)
    await brandDnaRef.update({
      extractionStatus: 'extracting_guidelines',
      updatedAt: Timestamp.now(),
    });

    // Generate content guidelines suggestions using Vertex AI
    let contentGuidelines: Partial<ContentGuidelines> = {};
    if (brandName) {
      try {
        console.log('[Brand Task] Generating content guidelines...');
        contentGuidelines = await generateContentGuidelinesSuggestions(
          brandName,
          normalizedUrl,
          websiteContent
        );
      } catch (error) {
        console.error('[Brand Task] Error generating content guidelines:', error);
        // Continue without content guidelines - user can fill manually
      }
    }

    // Build update object using dot-notation for update() compatibility
    const updateData: Record<string, unknown> = {
      extractionStatus: 'completed',
      extractionCompletedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    };

    // Only set branding if we have data
    if (Object.keys(extractedBranding).length > 0) {
      updateData['brandIdentity.branding'] = extractedBranding;
    }

    if (brandName) {
      updateData['brandIdentity.brandName'] = brandName;
    }

    // Save content guidelines suggestions if we have any
    if (Object.keys(contentGuidelines).length > 0) {
      // Clean the suggestions before saving
      const cleanedGuidelines: Partial<ContentGuidelines> = {};

      // Helper to clean bilingual array
      const cleanBilingualArray = (value: unknown): { en: string[]; es: string[] } | undefined => {
        if (value && typeof value === 'object' && !Array.isArray(value) && 'en' in value && 'es' in value) {
          const bilingual = value as { en: unknown; es: unknown };
          const en = Array.isArray(bilingual.en) ? bilingual.en.filter((v: unknown) => v && typeof v === 'string' && (v as string).trim().length > 0) as string[] : [];
          const es = Array.isArray(bilingual.es) ? bilingual.es.filter((v: unknown) => v && typeof v === 'string' && (v as string).trim().length > 0) as string[] : [];
          if (en.length > 0 || es.length > 0) {
            return { en, es };
          }
        }
        return undefined;
      };

      // Helper to clean bilingual string
      const cleanBilingualString = (value: unknown): { en: string; es: string } | undefined => {
        if (value && typeof value === 'object' && 'en' in value && 'es' in value) {
          const bilingual = value as { en: unknown; es: unknown };
          const en = typeof bilingual.en === 'string' ? bilingual.en.trim() : '';
          const es = typeof bilingual.es === 'string' ? bilingual.es.trim() : '';
          if (en.length > 0 || es.length > 0) {
            return { en, es };
          }
        }
        return undefined;
      };

      const cleanedMainGoals = cleanBilingualArray(contentGuidelines.mainGoals);
      if (cleanedMainGoals) cleanedGuidelines.mainGoals = cleanedMainGoals;

      const cleanedToneOfVoice = cleanBilingualArray(contentGuidelines.toneOfVoice);
      if (cleanedToneOfVoice) cleanedGuidelines.toneOfVoice = cleanedToneOfVoice;

      const cleanedTargetAudience = cleanBilingualArray(contentGuidelines.targetAudience);
      if (cleanedTargetAudience) cleanedGuidelines.targetAudience = cleanedTargetAudience;

      const cleanedAdditionalGuidance = cleanBilingualString(contentGuidelines.additionalGuidance);
      if (cleanedAdditionalGuidance) cleanedGuidelines.additionalGuidance = cleanedAdditionalGuidance;

      // Default language
      cleanedGuidelines.language = 'en';

      if (Object.keys(cleanedGuidelines).length > 0) {
        updateData['contentGuidelines'] = cleanedGuidelines;
        console.log('[Brand Task] Saving content guidelines suggestions');
      }
    }

    // Save extracted data to brand_dna
    // Use update() which supports dot-notation paths, with set+merge fallback for deleted docs
    try {
      await brandDnaRef.update(updateData);
    } catch (saveError: unknown) {
      // If document was deleted during extraction, recreate it with set+merge using nested structure
      const grpcError = saveError as { code?: number };
      if (grpcError.code === 5) {
        console.warn('[Brand Task] Document deleted during extraction, recreating with set+merge');
        const nestedData: Record<string, unknown> = {
          workspaceId,
          extractionStatus: 'completed',
          extractionCompletedAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        };
        const brandIdentityUpdate: Record<string, unknown> = {};
        if (Object.keys(extractedBranding).length > 0) {
          brandIdentityUpdate.branding = extractedBranding;
        }
        if (brandName) {
          brandIdentityUpdate.brandName = brandName;
        }
        if (Object.keys(brandIdentityUpdate).length > 0) {
          nestedData.brandIdentity = brandIdentityUpdate;
        }
        if (updateData.contentGuidelines) {
          nestedData.contentGuidelines = updateData.contentGuidelines;
        }
        await brandDnaRef.set(nestedData, { merge: true });
      } else {
        throw saveError;
      }
    }

    console.log(`✅ [Brand Task] Extraction completed for workspace ${workspaceId}`);

    // TODO: Re-enable sample post generation once we generate after social accounts are connected
    // so posts have proper platform assignments and reflect user-refined content guidelines.
    // let samplePostsGenerated = 0;
    // if (brandName && Object.keys(contentGuidelines).length > 0) {
    //   const lang = payload.locale || contentGuidelines.language || 'en';
    //   samplePostsGenerated = await generateSamplePosts(
    //     workspaceId, userId, brandName, normalizedUrl, contentGuidelines, lang,
    //   );
    // }
    const samplePostsGenerated = 0;

    return NextResponse.json({
      success: true,
      hasLogo: !!logoUrl,
      hasColors: !!branding.colors?.primary,
      hasContentGuidelines: Object.keys(contentGuidelines).length > 0,
      brandName,
      samplePostsGenerated,
    });

  } catch (error) {
    console.error('[Brand Task] Unexpected error:', error);

    try {
      await brandDnaRef.update({
        extractionStatus: 'failed',
        extractionError: error instanceof Error ? error.message : 'Unexpected error',
        updatedAt: Timestamp.now(),
      });
    } catch (updateError: unknown) {
      // If document was deleted, recreate with set+merge
      const grpcError = updateError as { code?: number };
      if (grpcError.code === 5) {
        try {
          await brandDnaRef.set({
            workspaceId,
            extractionStatus: 'failed',
            extractionError: error instanceof Error ? error.message : 'Unexpected error',
            updatedAt: Timestamp.now(),
          }, { merge: true });
        } catch (setError) {
          console.error('[Brand Task] Error recreating status:', setError);
        }
      } else {
        console.error('[Brand Task] Error updating status:', updateError);
      }
    }

    // Return 500 for transient errors - Cloud Tasks will retry
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Extraction failed' },
      { status: 500 }
    );
  }
}
