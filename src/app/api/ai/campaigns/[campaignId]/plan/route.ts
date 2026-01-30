import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { Campaign, BrandDNA } from '@/types/database';
import { getPlatformSpecs } from '@/lib/platforms/common/media-specs';
import {
  getVertexAIModel,
  buildBrandContext,
  fetchWebsiteContent,
  buildToolsForGeneration,
  TEXT_MODEL,
} from '@/lib/ai/shared-helpers';
import { checkAICredits } from '@/lib/quota-helpers';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { retryWithBackoff } from '@/lib/utils/retry';

// Allow up to 5 minutes for AI plan generation
export const maxDuration = 300;

const adminDb = getAdminDb();

/**
 * Validate campaign settings completeness
 * Only validates required fields that must be provided in the campaign create modal
 * Campaign plan endpoint uses ONLY campaign settings, not Brand DNA
 */
function validateCampaignSettings(campaign: Campaign & { id?: string }): string | null {
  const missing: string[] = []
  
  // Check brand identity - only brand name is required (from Brand DNA, but we still need it for identification)
  // This is just for the error message context, but we don't validate it here since it's not from campaign
  
  // Content Guidelines tone of voice is required from campaign settings
  const toneOfVoice = campaign?.settings?.toneOfVoice &&
    (Array.isArray(campaign.settings.toneOfVoice)
      ? campaign.settings.toneOfVoice.length > 0
      : !!campaign.settings.toneOfVoice)
  
  if (!toneOfVoice) {
    missing.push('Tone of Voice')
  }
  
  if (missing.length > 0) {
    return `Campaign settings incomplete. Please complete the following fields in the campaign: ${missing.join(', ')}`
  }
  
  return null
}



/**
 * Format platform media specifications for prompt
 * This helps the AI understand what media types each platform accepts
 * Note: Media requirements validation is handled centrally by compose components
 */
function formatPlatformMediaSpecsForPrompt(platforms: string[]): string {
  const parts: string[] = []
  
  for (const platform of platforms) {
    const specs = getPlatformSpecs(platform.toLowerCase())
    if (!specs) continue
    
    const mediaTypes: string[] = []
    
    // Collect supported media types (informational only - no requirements)
    if (specs.mediaTypes.image) {
      mediaTypes.push('image')
    }
    if (specs.mediaTypes.video) {
      mediaTypes.push('video')
    }
    if (specs.mediaTypes.document) {
      mediaTypes.push('document')
    }
    if (specs.mediaTypes.gif) {
      mediaTypes.push('gif')
    }
    
    const platformInfo: string[] = []
    platformInfo.push(`- ${specs.displayName} (${platform}):`)
    
    if (mediaTypes.length > 0) {
      platformInfo.push(`  * Supported media types: ${mediaTypes.join(', ')}`)
    } else {
      platformInfo.push(`  * Supported media types: none (text-only)`)
    }
    
    // Add max items per post info
    if (specs.maxTotalItems > 1) {
      platformInfo.push(`  * Max media items per post: ${specs.maxTotalItems}`)
    }
    
    // Add mixing capabilities
    if (specs.canMixImageAndVideo) {
      platformInfo.push(`  * Can mix images and videos: Yes`)
    }
    
    parts.push(platformInfo.join('\n'))
  }
  
  return parts.length > 0 ? parts.join('\n') : ''
}

interface PlannedPost {
  scheduledFor: string; // ISO date string
  suggestedTime: string; // e.g., "09:00"
  platforms: string[]; // e.g., ["x", "linkedin"]
  targetAudience: string[]; // Subset of main target audience
  primaryPurpose: string[]; // e.g., ["Educate", "Inspire"] - Legacy field, kept for backward compatibility
  toneOfVoice: string[]; // e.g., ["Professional", "Friendly"] - Legacy field, kept for backward compatibility
  goal?: string; // New field: replaces primaryPurpose - must be one of: 'Entertain', 'Educate', 'Start a conversation', 'Build authority', 'Promote (soft)', 'Promote (direct)'
  voice?: string; // New field: replaces toneOfVoice - must be one of: 'Founder-to-founder', 'Expert', 'Casual', 'Bold / opinionated', 'Calm & reflective'
  postFocus?: string; // Free text (1-2 sentences) describing the post focus
  topics?: string[]; // Proposed topics for this post focus based on campaign goals and brand data
}

interface CampaignPlan {
  posts: PlannedPost[];
  description: string; // Overall campaign description
  estimatedPosts: number;
}

// Options are now loaded directly from campaign settings - no fixed options or mapping needed

// Optimal posting time slots based on platform engagement research
// Morning, midday, and evening slots for varied engagement
const OPTIMAL_TIME_SLOTS = [
  { hour: 7, minute: 0 },   // Early morning
  { hour: 8, minute: 0 },   // Morning commute
  { hour: 8, minute: 30 },  // Morning
  { hour: 9, minute: 0 },   // Mid-morning
  { hour: 9, minute: 30 },  // Mid-morning
  { hour: 10, minute: 0 },  // Late morning
  { hour: 11, minute: 0 },  // Pre-lunch
  { hour: 12, minute: 0 },  // Lunch break
  { hour: 12, minute: 30 }, // Lunch
  { hour: 13, minute: 0 },  // Early afternoon
  { hour: 13, minute: 30 }, // Afternoon
  { hour: 14, minute: 0 },  // Mid-afternoon
  { hour: 17, minute: 0 },  // End of workday
  { hour: 17, minute: 30 }, // Evening commute
  { hour: 18, minute: 0 },  // Early evening
  { hour: 18, minute: 30 }, // Evening
  { hour: 19, minute: 0 },  // Evening relaxation
  { hour: 19, minute: 30 }, // Evening
];

// Helper function to calculate posting dates based on posting frequency
function calculatePostingDates(
  startDate: Date,
  endDate: Date,
  postingFrequency: string
): Date[] {
  const dates: Date[] = [];
  const start = new Date(startDate);
  const end = new Date(endDate);

  // Validate dates
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    process.stderr.write(`[calculatePostingDates] ERROR: Invalid dates! start=${startDate}, end=${endDate}\n`);
    // Return a single date for today as fallback
    const fallback = new Date();
    const timeSlot = OPTIMAL_TIME_SLOTS[0];
    fallback.setHours(timeSlot.hour, timeSlot.minute, 0, 0);
    return [fallback];
  }

  // Calculate total days in campaign
  const totalDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;

  // Log inputs for debugging
  process.stderr.write(`[calculatePostingDates] Input: start=${start.toISOString()}, end=${end.toISOString()}, freq=${postingFrequency}, totalDays=${totalDays}\n`);

  // Parse posting frequency to determine number of posts
  // Supports both English and Spanish frequency terms
  const freqLower = postingFrequency.toLowerCase();
  let numberOfPosts = 1;

  if (
    freqLower.includes('multiple times per day') ||
    freqLower.includes('multiple') ||
    freqLower.includes('varias veces al día') ||
    freqLower.includes('múltiples veces')
  ) {
    // 2 posts per day
    numberOfPosts = totalDays * 2;
  } else if (
    freqLower.includes('once per day') ||
    freqLower.includes('daily') ||
    freqLower.includes('una vez al día') ||
    freqLower.includes('diario') ||
    freqLower.includes('diariamente')
  ) {
    // 1 post per day
    numberOfPosts = totalDays;
  } else if (
    freqLower.includes('3-5 times per week') ||
    freqLower.includes('3-5') ||
    freqLower.includes('3-5 veces por semana')
  ) {
    // ~4 posts per week
    numberOfPosts = Math.ceil((totalDays / 7) * 4);
  } else if (
    freqLower.includes('2-3 times per week') ||
    freqLower.includes('2-3') ||
    freqLower.includes('2-3 veces por semana')
  ) {
    // ~2.5 posts per week
    numberOfPosts = Math.ceil((totalDays / 7) * 2.5);
  } else if (
    freqLower.includes('once per week') ||
    freqLower.includes('weekly') ||
    freqLower.includes('una vez por semana') ||
    freqLower.includes('semanal') ||
    freqLower.includes('semanalmente')
  ) {
    // 1 post per week
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 7));
  } else if (
    freqLower.includes('few times per month') ||
    freqLower.includes('monthly') ||
    freqLower.includes('veces al mes') ||
    freqLower.includes('mensual') ||
    freqLower.includes('mensualmente')
  ) {
    // ~3 posts per month
    numberOfPosts = Math.ceil((totalDays / 30) * 3);
  } else if (
    freqLower.includes('bi-weekly') ||
    freqLower.includes('quincenal') ||
    freqLower.includes('cada dos semanas')
  ) {
    // 1 post every 2 weeks
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 14));
  } else {
    // Default: daily (more reasonable default for social media campaigns)
    process.stderr.write(`[calculatePostingDates] WARNING: Unrecognized frequency "${postingFrequency}", defaulting to daily\n`);
    numberOfPosts = totalDays;
  }

  // Ensure at least 1 post
  numberOfPosts = Math.max(1, numberOfPosts);

  // Distribute posts evenly across the date range with varied optimal times
  if (numberOfPosts === 1) {
    // Single post in the middle of the campaign
    const midDate = new Date(start.getTime() + (end.getTime() - start.getTime()) / 2);
    const timeSlot = OPTIMAL_TIME_SLOTS[0];
    midDate.setHours(timeSlot.hour, timeSlot.minute, 0, 0);
    dates.push(midDate);
  } else {
    // Distribute posts evenly across the date range
    const interval = (end.getTime() - start.getTime()) / (numberOfPosts - 1);

    // Create date-only comparisons (without time) for range checking
    // This ensures posts on the last day are included even after setting optimal posting time
    const startDateOnly = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const endDateOnly = new Date(end.getFullYear(), end.getMonth(), end.getDate());

    for (let i = 0; i < numberOfPosts; i++) {
      const postDate = new Date(start.getTime() + (interval * i));
      // Use varied optimal times - cycle through the time slots
      const timeSlot = OPTIMAL_TIME_SLOTS[i % OPTIMAL_TIME_SLOTS.length];
      postDate.setHours(timeSlot.hour, timeSlot.minute, 0, 0);

      // Compare only the date part (ignore time) to include posts on the last day
      const postDateOnly = new Date(postDate.getFullYear(), postDate.getMonth(), postDate.getDate());
      if (postDateOnly >= startDateOnly && postDateOnly <= endDateOnly) {
        dates.push(postDate);
      }
    }
  }

  // Sort dates chronologically
  dates.sort((a, b) => a.getTime() - b.getTime());

  // Safety check: ensure at least one date is returned
  if (dates.length === 0) {
    process.stderr.write(`[calculatePostingDates] WARNING: No posting dates calculated! Adding start date as fallback. totalDays=${totalDays}, numberOfPosts=${numberOfPosts}\n`);
    const fallbackDate = new Date(start);
    const timeSlot = OPTIMAL_TIME_SLOTS[0];
    fallbackDate.setHours(timeSlot.hour, timeSlot.minute, 0, 0);
    dates.push(fallbackDate);
  }

  return dates;
}

// Helper function to generate varied posting times based on index
// Uses the same optimal time slots defined above for consistency
function getVariedPostingTime(index: number): string {
  const timeSlot = OPTIMAL_TIME_SLOTS[index % OPTIMAL_TIME_SLOTS.length];
  const hour = String(timeSlot.hour).padStart(2, '0');
  const minute = String(timeSlot.minute).padStart(2, '0');
  return `${hour}:${minute}`;
}

export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    // Verify authentication and subscription
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response
    }
    const authenticatedUserId = authResult.userId;

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid request body. Expected JSON with userId and workspaceId.' },
        { status: 400 }
      );
    }

    const { userId, workspaceId, platforms: requestedPlatforms } = body || {};
    const campaignId = params.campaignId;

    // Validate required fields
    if (!userId || !workspaceId || !campaignId) {
      return NextResponse.json(
        { error: 'Missing required fields: userId, workspaceId, and campaignId are required' },
        { status: 400 }
      );
    }

    // Verify the authenticated user matches the userId in the body
    if (authenticatedUserId !== userId) {
      return NextResponse.json(
        { error: 'Unauthorized - User ID mismatch' },
        { status: 403 }
      );
    }

    // Fetch the campaign
    const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
    if (!campaignDoc.exists) {
      return NextResponse.json(
        { error: 'Campaign not found' },
        { status: 404 }
      );
    }

    const campaignData = campaignDoc.data();

    // Log raw date data BEFORE any conversion to debug staging issues
    try {
      const startDateStr = campaignData?.startDate ? JSON.stringify(campaignData.startDate) : 'null';
      const endDateStr = campaignData?.endDate ? JSON.stringify(campaignData.endDate) : 'null';
      process.stderr.write(`[Campaign Plan] Raw campaignData.startDate: type=${typeof campaignData?.startDate}, value=${startDateStr.substring(0, 200)}\n`);
      process.stderr.write(`[Campaign Plan] Raw campaignData.endDate: type=${typeof campaignData?.endDate}, value=${endDateStr.substring(0, 200)}\n`);
    } catch (logError) {
      process.stderr.write(`[Campaign Plan] Error logging raw dates: ${logError}\n`);
    }

    const campaign = {
      id: campaignDoc.id,
      ...campaignData,
      // Don't convert here - let parseFirestoreDate handle all conversions for consistency
      startDate: campaignData?.startDate,
      endDate: campaignData?.endDate,
    } as Campaign & { id: string };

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

    // Fetch knowledge base data (products/services) - check both brandIdentity.products and knowledge_base collection
    let knowledgeBaseData: {
      products?: Array<{ name: string; description: string; keyFeatures?: string[]; pricing?: string }>;
      metrics?: Array<{ description: string }>;
    } | null = null;
    
    try {
      // First, check if products are in brandIdentity
      const brandIdentity = brandDna.brandIdentity as { products?: Array<{ name: string; description: string; keyFeatures?: string[]; pricing?: string }> } | undefined;
      if (brandIdentity?.products && Array.isArray(brandIdentity.products) && brandIdentity.products.length > 0) {
        knowledgeBaseData = { products: brandIdentity.products };
      } else {
        // Try knowledge_base collection
        const knowledgeBaseDoc = await adminDb.collection('knowledge_base').doc(workspaceId).get();
        if (knowledgeBaseDoc.exists) {
          const kbData = knowledgeBaseDoc.data();
          if (kbData?.products || kbData?.metrics) {
            knowledgeBaseData = {
              products: kbData.products || [],
              metrics: kbData.metrics || [],
            };
          }
        }
      }
    } catch (error) {
      console.warn('[Campaign Plan] Failed to fetch knowledge base data:', error);
    }

    // Validate campaign settings completeness (campaign plan uses ONLY campaign settings, not Brand DNA)
    const campaignValidationError = validateCampaignSettings(campaign);
    if (campaignValidationError) {
      // Update campaign status to failed
      await adminDb.collection('campaigns').doc(campaignId).update({
        planGenerationStatus: 'failed',
        planGenerationError: campaignValidationError,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return NextResponse.json(
        { error: campaignValidationError },
        { status: 400 }
      );
    }

    // Update campaign status to 'generating' with timestamp for timeout detection
    await adminDb.collection('campaigns').doc(campaignId).update({
      planGenerationStatus: 'generating',
      planGenerationError: null, // Clear any previous error
      planGenerationStartedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Check if workspace has Vertex AI Search configured for grounding
    let useGrounding = false;
    let searchConfig = null;
    try {
      const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
      if (workspaceDoc.exists) {
        const workspaceData = workspaceDoc.data();
        searchConfig = workspaceData?.searchConfig;
        useGrounding = searchConfig?.status === 'active';
        if (useGrounding) {
          console.log(`[Campaign Plan] Using grounded generation for workspace ${workspaceId}`);
        }
      }
    } catch (error) {
      console.warn('[Campaign Plan] Failed to check search config:', error);
    }

    // Calculate posting dates based on posting frequency from settings or postFrequency
    const postingFrequency = campaign.settings?.postingFrequency || campaign.postFrequency || 'weekly'

    // Handle Firestore Timestamps for startDate and endDate
    // Admin SDK Timestamps have _seconds/_nanoseconds or toDate() method
    const safeISOString = (d: Date): string => {
      try {
        return !isNaN(d.getTime()) ? d.toISOString() : 'Invalid Date';
      } catch {
        return 'Invalid Date';
      }
    };

    const parseFirestoreDate = (date: unknown, fieldName: string = 'unknown'): Date => {
      if (!date) {
        process.stderr.write(`[parseFirestoreDate] ${fieldName}: Date is null/undefined\n`);
        return new Date();
      }
      if (date instanceof Date) {
        process.stderr.write(`[parseFirestoreDate] ${fieldName}: Already a Date instance, value=${safeISOString(date)}\n`);
        return date;
      }
      // Check for toDate() method (Firestore Timestamp)
      if (typeof date === 'object' && date !== null && 'toDate' in date && typeof (date as { toDate: () => Date }).toDate === 'function') {
        const result = (date as { toDate: () => Date }).toDate();
        process.stderr.write(`[parseFirestoreDate] ${fieldName}: Used toDate() method, result=${safeISOString(result)}\n`);
        return result;
      }
      // Check for _seconds property (Admin SDK Timestamp serialized)
      if (typeof date === 'object' && date !== null && '_seconds' in date) {
        const ts = date as { _seconds: number; _nanoseconds?: number };
        const result = new Date(ts._seconds * 1000 + (ts._nanoseconds || 0) / 1000000);
        process.stderr.write(`[parseFirestoreDate] ${fieldName}: Used _seconds property, _seconds=${ts._seconds}, result=${safeISOString(result)}\n`);
        return result;
      }
      // Check for seconds property (another Timestamp format)
      if (typeof date === 'object' && date !== null && 'seconds' in date) {
        const ts = date as { seconds: number; nanoseconds?: number };
        const result = new Date(ts.seconds * 1000 + (ts.nanoseconds || 0) / 1000000);
        process.stderr.write(`[parseFirestoreDate] ${fieldName}: Used seconds property, seconds=${ts.seconds}, result=${safeISOString(result)}\n`);
        return result;
      }
      // Try parsing as string
      if (typeof date === 'string') {
        const parsed = new Date(date);
        if (!isNaN(parsed.getTime())) {
          process.stderr.write(`[parseFirestoreDate] ${fieldName}: Parsed from string, input="${date}", result=${safeISOString(parsed)}\n`);
          return parsed;
        }
        process.stderr.write(`[parseFirestoreDate] ${fieldName}: String parse failed, input="${date}"\n`);
      }
      // Try parsing as number (timestamp)
      if (typeof date === 'number') {
        const result = new Date(date);
        process.stderr.write(`[parseFirestoreDate] ${fieldName}: Used number as timestamp, input=${date}, result=${safeISOString(result)}\n`);
        return result;
      }
      // Log all keys if it's an object to help debug unknown formats
      if (typeof date === 'object' && date !== null) {
        const keys = Object.keys(date as object);
        process.stderr.write(`[parseFirestoreDate] ${fieldName}: Unknown object format, keys=[${keys.join(', ')}], value=${JSON.stringify(date).substring(0, 200)}\n`);
      } else {
        process.stderr.write(`[parseFirestoreDate] ${fieldName}: Unable to parse, type=${typeof date}, value=${JSON.stringify(date).substring(0, 100)}\n`);
      }
      return new Date();
    };

    const startDate = parseFirestoreDate(campaign.startDate, 'startDate');
    const endDate = parseFirestoreDate(campaign.endDate, 'endDate');

    // Log campaign date info using stderr for Cloud Run visibility
    const startStr = startDate instanceof Date && !isNaN(startDate.getTime()) ? startDate.toISOString() : String(startDate);
    const endStr = endDate instanceof Date && !isNaN(endDate.getTime()) ? endDate.toISOString() : String(endDate);
    process.stderr.write(`[Campaign Plan] Campaign dates: start=${startStr}, end=${endStr}, freq=${postingFrequency}\n`);

    const postingDates = calculatePostingDates(
      startDate,
      endDate,
      postingFrequency
    );

    // Log posting dates calculation (use stderr for Cloud Run visibility)
    process.stderr.write(`[Campaign Plan] Posting dates calculated: ${postingDates.length} dates, frequency: ${postingFrequency}\n`);

    // Get existing scheduled posts to avoid conflicts
    const existingPostsQuery = await adminDb
      .collection('posts')
      .where('workspaceId', '==', workspaceId)
      .where('status', 'in', ['draft', 'scheduled'])
      .get();

    const existingPosts = existingPostsQuery.docs.map(doc => {
      const data = doc.data();
      return {
        scheduledFor: data.scheduledFor?.toDate ? data.scheduledFor.toDate() : data.scheduledFor,
        platforms: data.platforms || [],
      };
    });

    // Content formats, content length, post structure, theme, and hashtags are no longer used
    // Format and length are handled in a later step
    
    // Use requested platforms directly
    const requestedPlatformsList = Array.isArray(requestedPlatforms) 
      ? requestedPlatforms 
      : (campaign.settings?.platforms || [])
    
    const finalPlatforms = requestedPlatformsList

    // Helper to convert Firestore Timestamp/string/Date to ISO string (with validation)
    const safeToISOString = (date: unknown): string => {
      try {
        if (!date) return new Date().toISOString();

        let dateObj: Date;
        if (date instanceof Date) {
          dateObj = date;
        } else if (typeof date === 'string') {
          dateObj = new Date(date);
        } else if (typeof date === 'object' && 'toDate' in date && typeof (date as { toDate: () => Date }).toDate === 'function') {
          dateObj = (date as { toDate: () => Date }).toDate();
        } else {
          return new Date().toISOString();
        }

        // Validate the date is valid before calling toISOString
        if (isNaN(dateObj.getTime())) {
          process.stderr.write(`[Campaign Plan] WARNING: Invalid date encountered: ${String(date)}\n`);
          return new Date().toISOString();
        }

        return dateObj.toISOString();
      } catch {
        process.stderr.write(`[Campaign Plan] WARNING: Error converting date: ${String(date)}\n`);
        return new Date().toISOString();
      }
    };

    // Prepare context for Gemini - include all form data
    const campaignContext = {
      name: campaign.name,
      description: campaign.description || '',
      startDate: safeToISOString(campaign.startDate),
      endDate: safeToISOString(campaign.endDate),
      targetAudience: campaign.settings?.targetAudience || '',
      // Demographics
      ageRange: Array.isArray(campaign.settings?.ageRange) 
        ? campaign.settings.ageRange.join(', ') 
        : '',
      gender: campaign.settings?.gender || '',
      location: Array.isArray(campaign.settings?.location) 
        ? campaign.settings.location.join(', ') 
        : '',
      incomeLevel: campaign.settings?.incomeLevel || '',
      businessType: campaign.settings?.businessType || '',
      // Content Guidelines
      keyMessages: campaign.settings?.keyMessages || '',
      additionalGuidance: campaign.settings?.additionalGuidance || campaign.settings?.doNotMention || '', // Fallback to doNotMention for backward compatibility
      contentPurpose: Array.isArray(campaign.settings?.contentPurpose) 
        ? campaign.settings.contentPurpose.join(', ') 
        : campaign.settings?.contentPurpose || '',
      contentPurposeArray: Array.isArray(campaign.settings?.contentPurpose) 
        ? campaign.settings.contentPurpose 
        : [],
      toneOfVoice: Array.isArray(campaign.settings?.toneOfVoice)
        ? campaign.settings.toneOfVoice.join(', ')
        : campaign.settings?.toneOfVoice || '',
      postingFrequency: campaign.settings?.postingFrequency || campaign.postFrequency || 'weekly',
      platforms: finalPlatforms.length > 0 ? finalPlatforms : (requestedPlatformsList || campaign.settings?.platforms || []),
      numberOfPosts: postingDates.length,
      language: campaign.settings?.language || 'en', // Content generation language
    };

    // Try to fetch website content for additional brand context using shared helper
    const websiteContent = await fetchWebsiteContent(workspaceId);

    // Build brand context - only use brand name from Brand DNA (for identification)
    // All content guidelines come from campaign settings only
    const baseBrandContext = buildBrandContext(brandDna);
    const brandContext = {
      ...baseBrandContext,
      // keyMessages comes from campaign settings, not Brand DNA
      knowledgeBase: knowledgeBaseData,
    };

    // Build target audience context from Campaign settings (targetAudience is not part of BrandDNA)
    const targetAudienceContext = {
      description: campaign.settings?.targetAudience || '',
      demographics: {
        ageRange: campaign.settings?.ageRange?.join(', ') || '',
        gender: campaign.settings?.gender || '',
        location: campaign.settings?.location?.join(', ') || '',
        incomeLevel: campaign.settings?.incomeLevel || '',
        businessType: campaign.settings?.businessType || '',
      },
      psychographics: {
        painPoints: '',
        goals: '',
        interests: '',
        lifestyle: '',
        buyingMotivations: ''
      }
    };

    // Log which tier/source we're using for additional context
    if (websiteContent?.source === 'vertex_search') {
      console.log('[Campaign Plan] ✓ Tier 1: Vertex AI Search available (will use RAG tool with datastore)');
    } else if (websiteContent?.source === 'firecrawl') {
      console.log('[Campaign Plan] ✓ Tier 2: Using Firecrawl scraped content as additional context');
    } else {
      console.log('[Campaign Plan] Using only Brand DNA (no website content available)');
    }

    // Format platform media specs for prompt
    const platformMediaSpecs = formatPlatformMediaSpecsForPrompt(finalPlatforms)

    // Get campaign goals from step 1 (stored in contentPurpose) - calculate before prompt
    // Use them directly as set by the user - no mapping needed
    let campaignGoals: string[] = []
    if (Array.isArray(campaign.settings?.contentPurpose) && campaign.settings.contentPurpose.length > 0) {
      // Use campaign goals directly as set by user
      campaignGoals = campaign.settings.contentPurpose
        .filter((p): p is string => typeof p === 'string' && p.trim() !== '')
    } else if (campaign.settings?.contentPurpose) {
      // Legacy support: if it's a string, split by comma
      const contentPurposeStr = typeof campaign.settings.contentPurpose === 'string' 
        ? campaign.settings.contentPurpose 
        : String(campaign.settings.contentPurpose)
      campaignGoals = contentPurposeStr.split(',').map((p: string) => p.trim()).filter((p: string) => p.length > 0)
    }
    
    // Get available voices from campaign settings (step 2)
    const availableVoices: string[] = Array.isArray(campaign.settings?.toneOfVoice) && campaign.settings.toneOfVoice.length > 0
      ? campaign.settings.toneOfVoice.filter((v): v is string => typeof v === 'string' && v.trim() !== '')
      : campaign.settings?.toneOfVoice
        ? typeof campaign.settings.toneOfVoice === 'string'
          ? [campaign.settings.toneOfVoice]
          : []
        : []

    // Generate plan using Vertex AI with shared helper
    const model = getVertexAIModel(TEXT_MODEL);

    const prompt = `You are a social media campaign strategist. Create a detailed campaign plan for ${brandContext.brandName}.

INFORMATION SOURCES:
${websiteContent?.source === 'vertex_search' && websiteContent.dataStoreId ? `
- Vertex AI Search: You have access to the brand's complete website via Vertex AI Search (datastore ID: ${websiteContent.dataStoreId}). 
  Use it to find relevant brand information, products, services, or any details that help create a comprehensive campaign plan.
  Query the website whenever you need specific information not provided in the sections below.
` : ''}
- Google Search: You have access to Google Search to find current, up-to-date information about:
  * Recent trends and developments in the industry
  * Current statistics and market data
  * Expert opinions and insights
  * Real-world examples and case studies
  * Industry best practices for social media campaigns
  Use Google Search to enhance the campaign plan with timely, relevant information.

CRITICAL RULE: You MUST ONLY use information from the sections below${websiteContent ? ', the website content/tool provided above' : ''}, and Google Search results. DO NOT invent, fabricate, or make up ANY information including: target audience characteristics, products, customers, metrics, news, or content themes. Use Google Search to find current, relevant information to enhance the campaign plan.

=== LANGUAGE REQUIREMENT (CRITICAL) ===
${campaignContext.language && campaignContext.language !== 'en' ? `
ALL GENERATED CONTENT MUST BE IN ${campaignContext.language === 'es' ? 'SPANISH (Español)' : campaignContext.language === 'fr' ? 'FRENCH (Français)' : campaignContext.language === 'de' ? 'GERMAN (Deutsch)' : campaignContext.language === 'pt' ? 'PORTUGUESE (Português)' : campaignContext.language === 'it' ? 'ITALIAN (Italiano)' : campaignContext.language.toUpperCase()}.
This includes:
- Campaign description
- Post focus descriptions (postFocus field)
- Topics for each post (topics field)
- Any other generated text content
Do NOT generate content in English - use ${campaignContext.language === 'es' ? 'Spanish' : campaignContext.language === 'fr' ? 'French' : campaignContext.language === 'de' ? 'German' : campaignContext.language === 'pt' ? 'Portuguese' : campaignContext.language === 'it' ? 'Italian' : campaignContext.language} only.
` : 'Generate all content in English.'}

=== BRAND IDENTITY (REQUIRED - USE ONLY THESE VALUES) ===
- Brand Name: ${brandContext.brandName}

${brandContext.knowledgeBase?.products && brandContext.knowledgeBase.products.length > 0 ? `
=== BRAND PRODUCTS/SERVICES (USE THIS TO PROPOSE TOPICS) ===
${brandContext.knowledgeBase.products.map((product, idx) => `
${idx + 1}. ${product.name}
   - Description: ${product.description}
   ${product.keyFeatures && product.keyFeatures.length > 0 ? `- Key Features: ${product.keyFeatures.join(', ')}` : ''}
   ${product.pricing ? `- Pricing: ${product.pricing}` : ''}
`).join('')}
` : ''}

${brandContext.knowledgeBase?.metrics && brandContext.knowledgeBase.metrics.length > 0 ? `
=== BRAND BUSINESS METRICS (USE THIS TO PROPOSE TOPICS) ===
${brandContext.knowledgeBase.metrics.map((metric, idx) => `
${idx + 1}. ${metric.description}
`).join('')}
` : ''}

CRITICAL: You MUST use ONLY the brand identity and knowledge base data provided above. DO NOT invent or modify these values.

=== TARGET AUDIENCE (REQUIRED - USE ONLY THIS DESCRIPTION AND CHARACTERISTICS) ===
- Description: ${targetAudienceContext.description || campaignContext.targetAudience || 'Not provided'}
${targetAudienceContext.demographics.ageRange ? `- Age Range: ${targetAudienceContext.demographics.ageRange}` : campaignContext.ageRange ? `- Age Range: ${campaignContext.ageRange}` : ''}
${targetAudienceContext.demographics.gender ? `- Gender: ${targetAudienceContext.demographics.gender}` : campaignContext.gender ? `- Gender: ${campaignContext.gender}` : ''}
${targetAudienceContext.demographics.location ? `- Location: ${targetAudienceContext.demographics.location}` : campaignContext.location ? `- Location: ${campaignContext.location}` : ''}
${targetAudienceContext.demographics.incomeLevel ? `- Income Level: ${targetAudienceContext.demographics.incomeLevel}` : campaignContext.incomeLevel ? `- Income Level: ${campaignContext.incomeLevel}` : ''}
${targetAudienceContext.demographics.businessType ? `- Business Type: ${targetAudienceContext.demographics.businessType}` : campaignContext.businessType ? `- Business Type: ${campaignContext.businessType}` : ''}

Psychographics (USE ONLY THESE - DO NOT INVENT):
${targetAudienceContext.psychographics.painPoints ? `- Pain Points: ${targetAudienceContext.psychographics.painPoints}` : '- Pain Points: Not provided - Do not invent pain points'}
${targetAudienceContext.psychographics.goals ? `- Goals: ${targetAudienceContext.psychographics.goals}` : '- Goals: Not provided - Do not invent goals'}
${targetAudienceContext.psychographics.interests ? `- Interests: ${targetAudienceContext.psychographics.interests}` : '- Interests: Not provided - Do not invent interests'}
${targetAudienceContext.psychographics.lifestyle ? `- Lifestyle: ${targetAudienceContext.psychographics.lifestyle}` : '- Lifestyle: Not provided - Do not invent lifestyle characteristics'}
${targetAudienceContext.psychographics.buyingMotivations ? `- Buying Motivations: ${targetAudienceContext.psychographics.buyingMotivations}` : '- Buying Motivations: Not provided - Do not invent buying motivations'}

CRITICAL: Use ONLY the target audience description and characteristics provided above. Do NOT invent demographics, pain points, goals, interests, lifestyle, buying motivations, decision styles, or brand perceptions not listed.

=== CONTENT GUIDELINES (REQUIRED - FOLLOW ONLY THESE) ===
${campaignContext.contentPurpose ? `- Content Purpose: ${campaignContext.contentPurpose}` : '- Content Purpose: Not provided'}
${campaignContext.toneOfVoice ? `- Tone of Voice: ${campaignContext.toneOfVoice}` : '- Tone of Voice: Not provided'}
${campaignContext.keyMessages ? `- Key Messages: ${campaignContext.keyMessages}` : '- Key Messages: Not provided'}
${campaignContext.additionalGuidance ? `- Additional Brand Guidance: ${campaignContext.additionalGuidance}` : '- Additional Brand Guidance: Not provided'}

CRITICAL: Follow ONLY these content guidelines. The "Additional Brand Guidance" may include topics to avoid, tone instructions, or other brand-specific rules. DO NOT add messages or topics not explicitly provided.

CAMPAIGN DETAILS:
- Campaign Name: ${campaignContext.name}
${campaignContext.description ? `- Description: ${campaignContext.description}` : ''}
- Start Date: ${campaignContext.startDate}
- End Date: ${campaignContext.endDate}
- Posting Frequency: ${campaignContext.postingFrequency}
- Number of Posts: ${campaignContext.numberOfPosts}
- Platforms: ${campaignContext.platforms.join(', ')}

PLATFORM MEDIA SPECIFICATIONS (CRITICAL - Use this to determine platform distribution):
${platformMediaSpecs}

OPTIMAL POSTING TIMES BY PLATFORM (CRITICAL - Vary times for each post):
- LinkedIn: Best times are 7:00-8:00 (early morning commute), 12:00-13:00 (lunch break), 17:00-18:00 (end of workday). Weekdays perform better.
- X/Twitter: Best times are 8:00-10:00 (morning), 12:00-13:00 (lunch), 17:00-19:00 (evening commute). Consistent throughout the week.
- Facebook: Best times are 9:00-10:00 (morning), 13:00-14:00 (early afternoon), 18:00-19:00 (evening). Engagement peaks mid-week.
- Threads: Best times are 7:00-9:00 (morning), 12:00-14:00 (midday), 19:00-21:00 (evening). Similar to Instagram patterns.
- Instagram: Best times are 6:00-9:00 (early morning), 12:00-14:00 (lunch), 19:00-21:00 (evening relaxation).

IMPORTANT TIME VARIATION RULES:
1. NEVER use the same time (e.g., 09:00) for all posts - this looks robotic and reduces engagement
2. Vary times across the day: mix morning (7:00-10:00), midday (11:00-14:00), and evening (17:00-20:00) slots
3. Consider the platform(s) for each post when selecting optimal times
4. Avoid scheduling at the exact same time as existing posts (see below)
5. Use realistic times in 30-minute increments (e.g., 08:30, 12:00, 17:30)

POSTING DATES (${postingDates.length} dates):
${postingDates.map((date, idx) => `${idx + 1}. ${safeToISOString(date)}`).join('\n')}

EXISTING SCHEDULED POSTS (AVOID these exact date/time combinations):
${existingPosts.length > 0 ? existingPosts.map((post, idx) => {
  const postDate = post.scheduledFor instanceof Date ? post.scheduledFor : new Date(post.scheduledFor);
  const timeStr = postDate.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${idx + 1}. ${safeToISOString(post.scheduledFor)} (${timeStr}) on ${post.platforms.join(', ')}`;
}).join('\n') : 'No existing posts - you have full flexibility with timing.'}

Create a strategic campaign plan with the following structure:

1. Campaign Goals: ${campaignContext.description ? `Use this exact description: "${campaignContext.description}"` : 'A brief description of the campaign and approach.'}

2. Post Schedule: For each of the ${campaignContext.numberOfPosts} posting dates, provide labels/categories:
   - scheduledFor: ISO date string (must match one of the posting dates)
   - suggestedTime: HH:MM format (consider optimal posting times for each platform)
   - platforms: Array of platform names from: ${campaignContext.platforms.join(', ')}. Distribute posts across different platforms to maximize reach.
   - targetAudience: Array of 1-2 specific audience segments (subset of main target audience, e.g., "Young professionals", "Small business owners", "Tech enthusiasts")
   - primaryPurpose: Array of 1-2 purposes. ${campaignContext.contentPurposeArray && campaignContext.contentPurposeArray.length > 0 ? `The campaign purposes are: ${campaignContext.contentPurposeArray.map(p => `"${p}"`).join(', ')}. 

CRITICAL DISTRIBUTION INSTRUCTIONS:
1. Use the purposes exactly as provided - each purpose is already separated and should be treated as-is
2. DISTRIBUTE these purposes evenly across DIFFERENT posts:
   - Count how many purposes are provided (e.g., if there are 4 purposes and 8 posts, assign each purpose to 2 posts)
   - Do NOT put all purposes in a single post
   - Each post should have 1-2 purposes maximum
   - Ensure all purposes are represented across the campaign posts
   - Cycle through purposes to ensure even distribution
   - Use the exact purpose text as provided (do not modify or map to other purposes)

Example: If purposes are ["Publicly launch the product", "Generate first leads", "Educate about value proposition"] and there are 6 posts:
- Post 1: ["Publicly launch the product"]
- Post 2: ["Generate first leads"]
- Post 3: ["Educate about value proposition"]
- Post 4: ["Publicly launch the product"]
- Post 5: ["Generate first leads"]
- Post 6: ["Educate about value proposition"]` : campaignContext.contentPurpose ? `The campaign purpose description is: "${campaignContext.contentPurpose}". Parse this into distinct purposes and distribute them evenly across posts.` : 'Use a variety of purposes, distributing them evenly across posts.'}
   - toneOfVoice: Array of 1-2 tones. ${campaignContext.toneOfVoice ? `Use tones from the brand's content guidelines: ${campaignContext.toneOfVoice}` : 'Use appropriate tones that match the brand personality and campaign goals.'}
   - goal: REQUIRED - Single goal value (string, not array). 
     ${campaignGoals.length > 0 ? `CRITICAL: The campaign goals from step 1 are: ${campaignGoals.map(g => `"${g}"`).join(', ')}. 
     You MUST use these exact goals and distribute them evenly across posts. Each post should have one of these goals.
     ` : 'Use the post\'s primaryPurpose as the goal value directly.'}
   - voice: REQUIRED - Single voice value (string, not array).
     ${availableVoices.length > 0 ? `CRITICAL: The available voices from step 2 are: ${availableVoices.map(v => `"${v}"`).join(', ')}. 
     You MUST use one of these exact voices for each post. Distribute voices evenly across posts.
     ` : `Use the post's toneOfVoice as the voice value directly. Campaign toneOfVoice setting: ${campaignContext.toneOfVoice || 'Not provided'}`}
   - postFocus: A 1-2 sentence description of what this specific post should focus on. This should align with the post's theme, primaryPurpose, and campaign goals. Be specific and actionable.
   - topics: Array of 3-5 specific topics for this post focus. CRITICAL: These topics MUST be based on:
     * The campaign goals and description
     * The brand's products/services (if provided in BRAND PRODUCTS/SERVICES section above)
     * The brand's value proposition and key features
     * The post's theme and primaryPurpose
     * The target audience's interests and pain points
     * DO NOT invent topics - use only information from the brand data, campaign goals, and target audience provided above
     * Topics should be specific and relevant to the post focus (e.g., "How to use [Product Feature]", "Benefits of [Service]", "[Industry Trend] impact on [Target Audience]")

Return your response as a JSON object with this exact structure:
{
  "description": "Overall campaign description...",
  "posts": [
    {
      "scheduledFor": "2024-01-15T08:00:00.000Z",
      "suggestedTime": "08:00",
      "platforms": ["linkedin"],
      "targetAudience": ["Young professionals"],
      "primaryPurpose": ["Educate"],
      "toneOfVoice": ["Professional"],
      "goal": "Educate",
      "voice": "Expert",
      "postFocus": "Educate young professionals about how our product solves their specific pain points",
      "topics": ["Product feature: Automated workflow", "Time-saving benefits", "ROI for small businesses", "Case study: 30% efficiency gain"]
    },
    ...
  ]
}

IMPORTANT REQUIREMENTS:
- Create EXACTLY ${campaignContext.numberOfPosts} posts (one for each posting date)
- Each post should ONLY have labels/chips - NO descriptions or content (except postFocus which is a 1-2 sentence description)
- Use ALL the provided information from Brand DNA section above, including products/services and metrics
- Before using any value, verify it exists in the provided sections above.
- CRITICAL FOR TOPICS: For each post, you MUST propose 3-5 specific topics based on:
  * The campaign goals and description provided
  * The brand's products/services (from BRAND PRODUCTS/SERVICES section if available)
  * The brand's value proposition, key features, and business metrics
  * The post's theme, primaryPurpose, and targetAudience
  * DO NOT invent topics - only use information from the brand data, campaign goals, and target audience provided above
  * Topics should be specific, actionable, and relevant to the post focus
  * Vary topics across posts to cover different aspects of the brand and campaign
- Distribute themes and purposes evenly across the campaign. CRITICAL FOR PURPOSES: 
  * INTELLIGENTLY analyze the campaign purpose description to identify ALL distinct purposes, whether comma-separated or in natural language
  * Look for connecting words ("and", "also", "plus", etc.) to identify multiple purposes even without commas
  * Extract each distinct purpose separately and map it to the appropriate standard purpose option
  * Count the total number of distinct purposes you identified
  * Distribute these purposes evenly across DIFFERENT posts - never put all purposes in a single post
  * Each post should have 1-2 purposes maximum
  * Ensure variety - do NOT use the same purpose for all posts
  * If there are more purposes than posts, cycle through them evenly (e.g., 4 purposes across 8 posts = each purpose appears in 2 posts)
  * If there are fewer purposes than posts, cycle through them to ensure even distribution
- CRITICAL: Vary posting times across all posts - DO NOT use 09:00 for every post. Use a mix of morning (07:00-10:00), midday (11:00-14:00), and evening (17:00-20:00) times based on each post's platforms
- Avoid scheduling at the same time as existing posts listed above
- Vary targetAudience segments to reach different parts of the main target audience
- Each post must have a unique scheduledFor date matching one of the posting dates provided
- All label arrays should have 1-2 items (except platforms which can have multiple)
- Make sure each post has at least one platform assigned
${campaignContext.language && campaignContext.language !== 'en' ? `- LANGUAGE: Generate ALL text content (description, postFocus, topics) in ${campaignContext.language === 'es' ? 'SPANISH' : campaignContext.language === 'fr' ? 'FRENCH' : campaignContext.language === 'de' ? 'GERMAN' : campaignContext.language === 'pt' ? 'PORTUGUESE' : campaignContext.language === 'it' ? 'ITALIAN' : campaignContext.language.toUpperCase()} - NOT in English` : ''}
`;

    // Build tools using shared helper
    const tools = buildToolsForGeneration({
      enableGoogleSearch: true,
      enableVertexAISearch: useGrounding && websiteContent?.source === 'vertex_search' && !!websiteContent.dataStoreId,
      vertexAISearchDataStoreId: websiteContent?.dataStoreId,
    });

    // Generate content with Vertex AI (with optional grounding)
    const generateConfig: {
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
      generationConfig: {
        temperature: number;
        maxOutputTokens: number;
        topP: number;
        topK: number;
      };
      tools?: Array<{ retrieval?: { vertexAiSearch?: { datastore: string } }; google_search?: Record<string, never> }>;
    } = {
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.8,
        maxOutputTokens: 8192,
        topP: 0.95,
        topK: 40,
      },
      tools,
    };

    if (tools && tools.length > 0) {
      console.log(`[Campaign Plan] Enabling tools:`, tools.map(t => t.retrieval ? 'Vertex AI Search' : 'Google Search').join(', '));
    }

    // Check AI credits before generation (estimate 10 credits for campaign plan)
    try {
      await checkAICredits(userId, 10);
    } catch (error) {
      // Update campaign status to 'failed' since we already set it to 'generating'
      const creditError = error instanceof Error ? error.message : 'Insufficient AI credits';
      await adminDb.collection('campaigns').doc(campaignId).update({
        planGenerationStatus: 'failed',
        planGenerationError: creditError,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return NextResponse.json(
        {
          error: creditError,
        },
        { status: 403 }
      );
    }

    // Use retry with exponential backoff for Vertex AI calls
    const result = await retryWithBackoff(
      async () => {
        try {
          const res = await model.generateContent(generateConfig);
          const text = res.response.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (!text) {
            process.stderr.write(`[Campaign Plan] Vertex AI returned empty response. Candidates: ${JSON.stringify(res.response.candidates || []).substring(0, 500)}\n`);
            throw new Error('No content generated from Gemini');
          }
          return res;
        } catch (err) {
          process.stderr.write(`[Campaign Plan] Vertex AI error: ${err instanceof Error ? err.message : String(err)}\n`);
          throw err;
        }
      },
      {
        maxRetries: 3,
        initialDelayMs: 2000,
        maxDelayMs: 30000,
        backoffMultiplier: 2,
        retryableErrors: (error: unknown) => {
          if (error instanceof Error) {
            const message = error.message.toLowerCase();
            return (
              message.includes('429') ||
              message.includes('rate limit') ||
              message.includes('resource exhausted') ||
              message.includes('too many requests') ||
              message.includes('quota exceeded') ||
              message.includes('500') ||
              message.includes('502') ||
              message.includes('503') ||
              message.includes('internal server error') ||
              message.includes('service unavailable')
            );
          }
          return false;
        },
      }
    );

    const response = result.response;
    const generatedText = response.candidates?.[0]?.content?.parts?.[0]?.text || '';

    // Log AI response metadata for debugging
    process.stderr.write(`[Campaign Plan] AI response received - candidates: ${response.candidates?.length || 0}, text length: ${generatedText.length}\n`);
    if (!generatedText) {
      process.stderr.write(`[Campaign Plan] WARNING: Empty AI response! Full response: ${JSON.stringify(response).substring(0, 500)}\n`);
    }

    // Extract token usage for credit calculation
    const usageMetadata = response.usageMetadata;
    const promptTokens = usageMetadata?.promptTokenCount || 0;
    const outputTokens = usageMetadata?.candidatesTokenCount || 0;
    process.stderr.write(`[Campaign Plan] Token usage - prompt: ${promptTokens}, output: ${outputTokens}\n`);
    const creditsUsed = calculateCreditsFromTokens(promptTokens, outputTokens);

    const text = generatedText;

    // Log raw AI response for debugging (use stderr to ensure it appears in Cloud Run logs)
    process.stderr.write(`[Campaign Plan] Raw AI response length: ${text.length} chars\n`);
    process.stderr.write(`[Campaign Plan] Raw AI response (first 500 chars): ${text.substring(0, 500)}\n`);

    // Parse JSON from response (may have markdown code blocks)
    let planJson: CampaignPlan;
    try {
      // Try to extract JSON from markdown code blocks if present
      const jsonMatch = text.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/) || text.match(/(\{[\s\S]*\})/);
      const jsonString = jsonMatch ? jsonMatch[1] : text;
      process.stderr.write(`[Campaign Plan] JSON string length: ${jsonString?.length || 0}\n`);
      planJson = JSON.parse(jsonString);
      // Log all top-level keys to see what structure AI returned
      process.stderr.write(`[Campaign Plan] Parsed JSON keys: ${Object.keys(planJson).join(', ')}\n`);
      process.stderr.write(`[Campaign Plan] Parsed AI response - posts count: ${planJson.posts?.length || 0}, description length: ${planJson.description?.length || 0}\n`);
      // If posts is missing but there's another array, try to use it
      if (!planJson.posts || planJson.posts.length === 0) {
        const planRecord = planJson as unknown as Record<string, unknown>;
        const arrayKeys = Object.keys(planJson).filter(k => Array.isArray(planRecord[k]));
        process.stderr.write(`[Campaign Plan] WARNING: No posts! Array fields found: ${arrayKeys.join(', ') || 'none'}\n`);
        // Try common alternative key names
        const altKeys = ['scheduled_posts', 'scheduledPosts', 'content', 'items', 'schedule'];
        for (const key of altKeys) {
          const altValue = planRecord[key];
          if (Array.isArray(altValue) && altValue.length > 0) {
            process.stderr.write(`[Campaign Plan] Found posts under alternative key '${key}' with ${altValue.length} items\n`);
            planJson.posts = altValue as typeof planJson.posts;
            break;
          }
        }
      }
    } catch (parseError) {
      process.stderr.write(`[Campaign Plan] Failed to parse Gemini response: ${parseError}\n`);
      process.stderr.write(`[Campaign Plan] Raw response text (first 500 chars): ${text.substring(0, 500)}\n`);
      // Fallback: create a basic plan structure with labels
      
      // Include custom purpose values from campaign settings
      const customPurposes = Array.isArray(campaign.settings?.contentPurpose) && campaign.settings.contentPurpose.length > 0
        ? campaign.settings.contentPurpose
        : campaign.settings?.contentPurpose
          ? [campaign.settings.contentPurpose]
          : []
      // Flatten to ensure all items are strings
      const flattenedCustomPurposes = customPurposes.flat().filter((s): s is string => typeof s === 'string')
      const defaultPurposes: string[] = flattenedCustomPurposes.length > 0
        ? flattenedCustomPurposes
        : ['Educate', 'Inspire']
      
      // Include custom tone values from campaign settings
      const customTones = Array.isArray(campaign.settings?.toneOfVoice) && campaign.settings.toneOfVoice.length > 0
        ? campaign.settings.toneOfVoice
        : campaign.settings?.toneOfVoice
          ? [campaign.settings.toneOfVoice]
          : []
      // Flatten to ensure all items are strings
      const flattenedCustomTones = customTones.flat().filter((s): s is string => typeof s === 'string')
      const defaultTones: string[] = flattenedCustomTones.length > 0
        ? flattenedCustomTones
        : ['Professional', 'Friendly']
      
      planJson = {
        description: campaign.description || 'Campaign focusing on engaging the target audience with varied content formats.',
        posts: postingDates.map((date, idx) => ({
          scheduledFor: date.toISOString(),
          suggestedTime: getVariedPostingTime(idx),
          platforms: requestedPlatforms || campaign.settings?.platforms || ['x'],
          targetAudience: (() => {
            // Handle targetAudience from campaign settings - can be string or array
            // Note: targetAudience from step 2 is stored as an array
            const campaignAudience = campaign.settings?.targetAudience
            if (Array.isArray(campaignAudience) && campaignAudience.length > 0) {
              // Already an array from step 2
              return campaignAudience
            } else if (typeof campaignAudience === 'string' && campaignAudience.trim()) {
              // Legacy: string format, convert to array
              return [campaignAudience.trim()]
            }
            return ['General audience']
          })(),
          primaryPurpose: [defaultPurposes[idx % defaultPurposes.length]],
          toneOfVoice: [defaultTones[idx % defaultTones.length]],
          goal: campaignGoals.length > 0 
            ? campaignGoals[idx % campaignGoals.length]
            : (defaultPurposes[idx % defaultPurposes.length] || ''),
          voice: availableVoices.length > 0
            ? availableVoices[idx % availableVoices.length]
            : (defaultTones[idx % defaultTones.length] || ''),
          postFocus: undefined, // Will be generated by AI in normal flow
          topics: undefined, // Will be generated by AI in normal flow
        })),
        estimatedPosts: postingDates.length,
      };
    }

    // Validate and enhance the plan
    
    // Include custom tone values from campaign settings
    const customTones = Array.isArray(campaign.settings?.toneOfVoice) && campaign.settings.toneOfVoice.length > 0
      ? campaign.settings.toneOfVoice
      : campaign.settings?.toneOfVoice
        ? [campaign.settings.toneOfVoice]
        : []
    // Flatten to ensure all items are strings
    const flattenedCustomTones = customTones.flat().filter((s): s is string => typeof s === 'string')
    const defaultTones: string[] = flattenedCustomTones.length > 0
      ? flattenedCustomTones
      : ['Professional', 'Friendly']
    
    // Determine agreed platforms from campaign settings or request (use filtered compatible platforms)
    const agreedPlatforms = finalPlatforms.length > 0 ? finalPlatforms : (requestedPlatformsList || campaign.settings?.platforms || ['x'])
    
    // Use campaignGoals for distribution (these are the actual values from campaign settings)
    // campaignGoals was calculated earlier before the prompt
    const purposesToDistribute = campaignGoals
    
    // Ensure posts array exists and has items - also handle empty array case
    process.stderr.write(`[Campaign Plan] Checking posts array: exists=${!!planJson.posts}, isArray=${Array.isArray(planJson.posts)}, length=${planJson.posts?.length || 0}, expected=${postingDates.length}\n`);
    if (!planJson.posts || !Array.isArray(planJson.posts) || planJson.posts.length === 0) {
      process.stderr.write(`[Campaign Plan] AI returned no posts, generating fallback for ${postingDates.length} dates\n`);
      planJson.posts = postingDates.map((date, idx) => ({
        scheduledFor: date.toISOString(),
        suggestedTime: getVariedPostingTime(idx),
        platforms: agreedPlatforms,
        targetAudience: [campaign.settings?.targetAudience || 'General audience'],
        primaryPurpose: [purposesToDistribute[idx % purposesToDistribute.length]],
        toneOfVoice: [defaultTones[idx % defaultTones.length]],
        goal: campaignGoals.length > 0
          ? campaignGoals[idx % campaignGoals.length]
          : (purposesToDistribute[idx % purposesToDistribute.length] || ''),
        voice: availableVoices.length > 0
          ? availableVoices[idx % availableVoices.length]
          : (defaultTones[idx % defaultTones.length] || ''),
        postFocus: undefined, // Will be generated by AI in normal flow
        topics: undefined, // Will be generated by AI in normal flow
      }));
      process.stderr.write(`[Campaign Plan] Fallback created ${planJson.posts.length} posts\n`);
    }

    // If AI returned fewer posts than expected, pad with additional posts for remaining dates
    if (planJson.posts.length < postingDates.length) {
      process.stderr.write(`[Campaign Plan] AI returned ${planJson.posts.length} posts but expected ${postingDates.length}, adding ${postingDates.length - planJson.posts.length} more posts\n`);

      // Find which dates are already covered by AI posts
      const existingDates = new Set(
        planJson.posts.map(post => {
          const date = new Date(post.scheduledFor);
          return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        })
      );

      // Add posts for dates that are missing
      const startIdx = planJson.posts.length;
      for (let i = 0; i < postingDates.length; i++) {
        const date = postingDates[i];
        const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

        if (!existingDates.has(dateKey)) {
          const idx = startIdx + (planJson.posts.length - startIdx);
          planJson.posts.push({
            scheduledFor: date.toISOString(),
            suggestedTime: getVariedPostingTime(idx),
            platforms: agreedPlatforms,
            targetAudience: [campaign.settings?.targetAudience || 'General audience'],
            primaryPurpose: [purposesToDistribute[idx % purposesToDistribute.length]],
            toneOfVoice: [defaultTones[idx % defaultTones.length]],
            goal: campaignGoals.length > 0
              ? campaignGoals[idx % campaignGoals.length]
              : (purposesToDistribute[idx % purposesToDistribute.length] || ''),
            voice: availableVoices.length > 0
              ? availableVoices[idx % availableVoices.length]
              : (defaultTones[idx % defaultTones.length] || ''),
            postFocus: undefined,
            topics: undefined,
          });
        }
      }

      // Sort posts by date to maintain chronological order
      planJson.posts.sort((a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime());
      process.stderr.write(`[Campaign Plan] After padding: ${planJson.posts.length} posts\n`);
    }

    // Final check before processing
    process.stderr.write(`[Campaign Plan] Posts after fallback check: ${planJson.posts?.length || 0}\n`);

    // Helper function to apply suggestedTime to a date
    const applyTimeToDate = (dateStr: string, timeStr: string): string => {
      try {
        const date = new Date(dateStr);
        if (isNaN(date.getTime())) return dateStr;

        // Parse time string (HH:MM format)
        const timeMatch = timeStr.match(/^(\d{1,2}):(\d{2})$/);
        if (timeMatch) {
          const hour = parseInt(timeMatch[1], 10);
          const minute = parseInt(timeMatch[2], 10);
          if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
            date.setHours(hour, minute, 0, 0);
          }
        }
        return date.toISOString();
      } catch {
        return dateStr;
      }
    };

    // Helper function to check if a time conflicts with existing posts
    const hasTimeConflict = (dateStr: string, platforms: string[]): boolean => {
      const postDate = new Date(dateStr);
      if (isNaN(postDate.getTime())) return false;

      // Check against existing scheduled posts
      for (const existing of existingPosts) {
        const existingDate = existing.scheduledFor instanceof Date
          ? existing.scheduledFor
          : new Date(existing.scheduledFor);

        if (isNaN(existingDate.getTime())) continue;

        // Check if same day and within 30 minutes
        const timeDiff = Math.abs(postDate.getTime() - existingDate.getTime());
        const thirtyMinutes = 30 * 60 * 1000;

        if (timeDiff < thirtyMinutes) {
          // Check if any platforms overlap
          const platformsOverlap = platforms.some(p => existing.platforms.includes(p));
          if (platformsOverlap) {
            return true;
          }
        }
      }
      return false;
    };

    // Helper function to find a non-conflicting time
    const findNonConflictingTime = (dateStr: string, platforms: string[], startIdx: number): string => {
      const date = new Date(dateStr);
      if (isNaN(date.getTime())) return dateStr;

      // Try different time slots until we find one without conflict
      for (let i = 0; i < OPTIMAL_TIME_SLOTS.length; i++) {
        const slotIdx = (startIdx + i) % OPTIMAL_TIME_SLOTS.length;
        const timeSlot = OPTIMAL_TIME_SLOTS[slotIdx];
        const testDate = new Date(date);
        testDate.setHours(timeSlot.hour, timeSlot.minute, 0, 0);
        const testDateStr = testDate.toISOString();

        if (!hasTimeConflict(testDateStr, platforms)) {
          return testDateStr;
        }
      }

      // If all slots conflict, return original with a slight offset
      return dateStr;
    };

    // Ensure all posts have required fields with proper structure
    planJson.posts = planJson.posts.map((post, idx) => {
      // Use platforms from post or fallback to agreed platforms
      const postPlatforms = Array.isArray(post.platforms) && post.platforms.length > 0
        ? post.platforms.filter(p => agreedPlatforms.includes(p))
        : agreedPlatforms

      // Get the base scheduledFor date
      let scheduledFor = post.scheduledFor || postingDates[idx]?.toISOString() || new Date().toISOString();
      const suggestedTime = post.suggestedTime || getVariedPostingTime(idx);

      // Apply the suggested time to the scheduledFor date
      scheduledFor = applyTimeToDate(scheduledFor, suggestedTime);

      // Check for conflicts and adjust if needed
      const finalPlatforms = postPlatforms.length > 0 ? postPlatforms : agreedPlatforms;
      if (hasTimeConflict(scheduledFor, finalPlatforms)) {
        process.stderr.write(`[Campaign Plan] Time conflict detected for post ${idx}, finding alternative time\n`);
        scheduledFor = findNonConflictingTime(scheduledFor, finalPlatforms, idx);
      }

      return {
        scheduledFor,
        suggestedTime,
        platforms: postPlatforms.length > 0 ? postPlatforms : agreedPlatforms,
        targetAudience: (() => {
          // Use targetAudience from AI response if available
          if (Array.isArray(post.targetAudience) && post.targetAudience.length > 0) {
            return post.targetAudience
          }
          // Fallback to campaign settings - handle both string and array
          // Note: targetAudience from step 2 is stored as an array
          const campaignAudience = campaign.settings?.targetAudience
          if (Array.isArray(campaignAudience) && campaignAudience.length > 0) {
            // Already an array from step 2
            return campaignAudience
          } else if (typeof campaignAudience === 'string' && campaignAudience.trim()) {
            // Legacy: string format, convert to array
            return [campaignAudience.trim()]
          }
          // Use campaign targetAudience description as fallback
          const audienceDescription = campaign.settings?.targetAudience || ''
          if (audienceDescription && typeof audienceDescription === 'string' && audienceDescription.trim()) {
            return [audienceDescription.trim()]
          }
          return ['General audience']
        })(),
        primaryPurpose: (() => {
          // All purposes are treated equally - use purposesToDistribute directly
          // Handle both array and string formats from AI response
          if (Array.isArray(post.primaryPurpose) && post.primaryPurpose.length > 0) {
            // Filter to only include non-empty strings
            const validPurposes = post.primaryPurpose.filter((p): p is string => {
              return typeof p === 'string' && p.trim() !== ''
            })
            if (validPurposes.length > 0) {
              // Check if any match our purposes (case-insensitive), otherwise use as-is
              return validPurposes.map((p: string) => {
                const trimmed = p.trim()
                // Try to find exact match in purposesToDistribute (case-insensitive)
                const matched = purposesToDistribute.find(cp => cp.toLowerCase() === trimmed.toLowerCase())
                return matched || trimmed
              })
            }
          }
          // Handle case where AI might return purpose as a string (runtime edge case)
          const purposeValue = post.primaryPurpose as string[] | string | undefined
          if (typeof purposeValue === 'string' && purposeValue.trim() !== '') {
            const purposeStr = purposeValue.trim()
            // Try to find match in purposesToDistribute
            const matchedPurpose = purposesToDistribute.find(cp => 
              cp.toLowerCase() === purposeStr.toLowerCase()
            )
            return [matchedPurpose || purposeStr]
          }
          // Fallback: distribute campaign goals evenly across posts
          // Cycle through campaignGoals to ensure all goals are represented
          return [campaignGoals[idx % campaignGoals.length]]
        })(),
        toneOfVoice: Array.isArray(post.toneOfVoice) && post.toneOfVoice.length > 0
          ? post.toneOfVoice
          : [defaultTones[idx % defaultTones.length]],
        goal: (() => {
          // Use goal if provided by AI, otherwise use from primaryPurpose or campaign goals
          if (typeof post.goal === 'string' && post.goal.trim() !== '') {
            return post.goal.trim()
          }
          // Use from primaryPurpose if available, or use campaign goals directly
          const purposeValue = Array.isArray(post.primaryPurpose) && post.primaryPurpose.length > 0
            ? post.primaryPurpose[0]
            : typeof post.primaryPurpose === 'string'
            ? post.primaryPurpose
            : campaignGoals.length > 0
            ? campaignGoals[idx % campaignGoals.length]
            : ''
          return purposeValue || ''
        })(),
        voice: (() => {
          // Use voice if provided by AI, otherwise use from toneOfVoice or campaign settings
          if (typeof post.voice === 'string' && post.voice.trim() !== '') {
            return post.voice.trim()
          }
          // Use from toneOfVoice if available, or use available voices from campaign settings
          const toneValue = Array.isArray(post.toneOfVoice) && post.toneOfVoice.length > 0
            ? post.toneOfVoice[0]
            : typeof post.toneOfVoice === 'string'
            ? post.toneOfVoice
            : availableVoices.length > 0
            ? availableVoices[idx % availableVoices.length]
            : (defaultTones[idx % defaultTones.length] || '')
          return toneValue || ''
        })(),
        postFocus: typeof post.postFocus === 'string' && post.postFocus.trim() !== ''
          ? post.postFocus.trim()
          : undefined,
        topics: Array.isArray(post.topics) && post.topics.length > 0
          ? post.topics.filter((t): t is string => typeof t === 'string' && t.trim() !== '')
          : undefined,
      }
    });

    // Post-processing: Check for conflicts between the newly generated posts themselves
    // and adjust times if posts on the same day have overlapping times
    const processedPosts = [...planJson.posts];
    for (let i = 1; i < processedPosts.length; i++) {
      const currentPost = processedPosts[i];
      const currentDate = new Date(currentPost.scheduledFor);
      if (isNaN(currentDate.getTime())) continue;

      // Check against all previous posts in this plan
      for (let j = 0; j < i; j++) {
        const prevPost = processedPosts[j];
        const prevDate = new Date(prevPost.scheduledFor);
        if (isNaN(prevDate.getTime())) continue;

        // Check if same day and within 30 minutes
        const timeDiff = Math.abs(currentDate.getTime() - prevDate.getTime());
        const thirtyMinutes = 30 * 60 * 1000;

        if (timeDiff < thirtyMinutes) {
          // Check if any platforms overlap
          const platformsOverlap = currentPost.platforms.some(p => prevPost.platforms.includes(p));
          if (platformsOverlap) {
            process.stderr.write(`[Campaign Plan] Internal conflict detected between posts ${j} and ${i}, adjusting time\n`);

            // Find a non-conflicting time for the current post
            // Try different time slots
            let foundNonConflicting = false;
            for (let k = 0; k < OPTIMAL_TIME_SLOTS.length && !foundNonConflicting; k++) {
              const slotIdx = (i + k) % OPTIMAL_TIME_SLOTS.length;
              const timeSlot = OPTIMAL_TIME_SLOTS[slotIdx];
              const testDate = new Date(currentDate);
              testDate.setHours(timeSlot.hour, timeSlot.minute, 0, 0);

              // Check if this new time conflicts with any previous post
              let hasConflict = false;
              for (let m = 0; m < i; m++) {
                const checkDate = new Date(processedPosts[m].scheduledFor);
                const checkDiff = Math.abs(testDate.getTime() - checkDate.getTime());
                if (checkDiff < thirtyMinutes) {
                  const checkPlatformsOverlap = currentPost.platforms.some(p => processedPosts[m].platforms.includes(p));
                  if (checkPlatformsOverlap) {
                    hasConflict = true;
                    break;
                  }
                }
              }

              if (!hasConflict) {
                processedPosts[i] = {
                  ...currentPost,
                  scheduledFor: testDate.toISOString(),
                  suggestedTime: `${String(timeSlot.hour).padStart(2, '0')}:${String(timeSlot.minute).padStart(2, '0')}`,
                };
                foundNonConflicting = true;
              }
            }
            break; // Move to next post after adjusting
          }
        }
      }
    }
    planJson.posts = processedPosts;

    planJson.estimatedPosts = planJson.posts.length;
    planJson.description = planJson.description || campaign.description || 'Campaign focusing on engaging the target audience.';

    // Use stderr to ensure logging appears in Cloud Run
    process.stderr.write(`[Campaign Plan] Final plan to save: postsCount=${planJson.posts.length}, estimatedPosts=${planJson.estimatedPosts}, descriptionLength=${planJson.description?.length || 0}\n`);
    process.stderr.write(`[Campaign Plan] First post sample: ${planJson.posts[0] ? JSON.stringify(planJson.posts[0]).substring(0, 300) : 'NO POSTS'}\n`);

    // Save plan to Firestore
    await adminDb.collection('campaign_plans').doc(campaignId).set({
      campaignId,
      workspaceId,
      userId,
      plan: planJson,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    // Update campaign status to 'completed'
    await adminDb.collection('campaigns').doc(campaignId).update({
      planGenerationStatus: 'completed',
      planGenerationError: null,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Prepare response data first (before recording credits)
    const responseData = {
      success: true,
      plan: planJson,
    };

    // Record credits ONLY after successful plan generation and saving
    // This ensures credits are only deducted if the operation fully succeeds
    if (creditsUsed > 0) {
      try {
        // Fetch workspace name for metadata
        let workspaceName: string | undefined;
        try {
          const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
          if (workspaceDoc.exists) {
            workspaceName = workspaceDoc.data()?.name;
          }
        } catch (error) {
          console.error('Error fetching workspace name:', error);
        }

        await recordAICreditUsage(userId, creditsUsed, {
          workspaceId,
          workspaceName,
          operation: 'campaign-plan',
          campaignId,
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

    // Return response - if this fails, credits would already be deducted, but this is very unlikely
    return NextResponse.json(responseData);
  } catch (error) {
    console.error('Error generating campaign plan:', error);

    // Update campaign status to 'failed'
    try {
      const campaignId = params.campaignId;
      await adminDb.collection('campaigns').doc(campaignId).update({
        planGenerationStatus: 'failed',
        planGenerationError: error instanceof Error ? error.message : 'Failed to generate campaign plan',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (updateError) {
      console.error('Error updating campaign status to failed:', updateError);
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to generate campaign plan' },
      { status: 500 }
    );
  }
}

// Timeout threshold for stuck generation (5 minutes)
const GENERATION_TIMEOUT_MS = 5 * 60 * 1000;

export async function GET(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const campaignId = params.campaignId;

    const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();

    if (!planDoc.exists) {
      // Check if campaign is stuck in 'generating' status without a plan
      // This can happen if the API timed out before saving the plan
      try {
        const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
        if (campaignDoc.exists) {
          const campaignData = campaignDoc.data();
          const status = campaignData?.planGenerationStatus;
          const startedAt = campaignData?.planGenerationStartedAt;

          if (status === 'generating' || status === 'pending') {
            // Check if it's been stuck for too long
            let isStuck = false;
            if (startedAt) {
              const startTime = startedAt.toDate ? startedAt.toDate() : new Date(startedAt);
              const elapsed = Date.now() - startTime.getTime();
              isStuck = elapsed > GENERATION_TIMEOUT_MS;
            } else {
              // No start time recorded, consider it stuck after any reasonable time
              isStuck = true;
            }

            if (isStuck) {
              // Update status to failed since no plan was generated
              await adminDb.collection('campaigns').doc(campaignId).update({
                planGenerationStatus: 'failed',
                planGenerationError: 'Generation timed out. Please try again.',
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              });
              console.log(`[Campaign Plan GET] Marked stuck campaign ${campaignId} as failed (no plan exists)`);

              return NextResponse.json(
                {
                  error: 'Campaign plan generation timed out. Please try again.',
                  timedOut: true,
                },
                { status: 408 }
              );
            }
          }
        }
      } catch (statusError) {
        console.error('Error checking stuck generation status:', statusError);
      }

      return NextResponse.json(
        { error: 'Campaign plan not found' },
        { status: 404 }
      );
    }

    const planData = planDoc.data();
    
    // Check if plan has been approved
    if (planData?.planApprovedAt) {
      // Return the plan data along with the approved status for read-only display
      return NextResponse.json(
        {
          error: 'Plan has already been approved',
          planApproved: true,
          planApprovedAt: planData.planApprovedAt.toDate ? planData.planApprovedAt.toDate().toISOString() : planData.planApprovedAt,
          plan: planData?.plan,
          postDecisions: planData?.postDecisions,
        },
        { status: 403 }
      );
    }
    
    // Validate and clean postDecisions to ensure only valid decisions are returned
    // Only include decisions for posts that exist in the plan
    let cleanedPostDecisions: Record<string, 'accept' | 'discard'> | null = null
    if (planData?.postDecisions && planData?.plan?.posts) {
      const posts = planData.plan.posts
      const rawDecisions = planData.postDecisions
      
      // Ensure postDecisions is an object
      if (typeof rawDecisions === 'object' && rawDecisions !== null && !Array.isArray(rawDecisions)) {
        cleanedPostDecisions = {}
        Object.entries(rawDecisions).forEach(([indexStr, decision]) => {
          // Skip if decision is null, undefined, or not a valid string
          if (!decision || typeof decision !== 'string') {
            return
          }
          
          const index = parseInt(indexStr, 10)
          // Only include if:
          // 1. Index is a valid integer
          // 2. Post exists at this index
          // 3. Decision value is valid ('accept' or 'discard')
          // 4. cleanedPostDecisions is not null (TypeScript guard)
          if (
            cleanedPostDecisions !== null &&
            !isNaN(index) &&
            Number.isInteger(index) &&
            index >= 0 &&
            Array.isArray(posts) &&
            index < posts.length &&
            (decision === 'accept' || decision === 'discard')
          ) {
            cleanedPostDecisions[indexStr] = decision as 'accept' | 'discard'
          }
        })
        
        // Set to null if no valid decisions found
        if (Object.keys(cleanedPostDecisions).length === 0) {
          cleanedPostDecisions = null
        }
      }
    }
    
    // Defensive fix: If plan exists but status is still 'generating', update it to 'completed'
    // This handles cases where the status update failed or was interrupted
    try {
      const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
      if (campaignDoc.exists) {
        const campaignData = campaignDoc.data();
        if (campaignData?.planGenerationStatus === 'generating' || campaignData?.planGenerationStatus === 'pending') {
          await adminDb.collection('campaigns').doc(campaignId).update({
            planGenerationStatus: 'completed',
            planGenerationError: null,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
          console.log(`[Campaign Plan GET] Fixed stale planGenerationStatus for campaign ${campaignId}`);
        }
      }
    } catch (statusError) {
      // Don't fail the request if status update fails, just log it
      console.error('Error fixing stale planGenerationStatus:', statusError);
    }

    return NextResponse.json({
      success: true,
      plan: planData?.plan,
      postDecisions: cleanedPostDecisions,
      createdAt: planData?.createdAt?.toDate ? planData.createdAt.toDate().toISOString() : planData?.createdAt,
      updatedAt: planData?.updatedAt?.toDate ? planData.updatedAt.toDate().toISOString() : planData?.updatedAt,
      planApprovedAt: planData?.planApprovedAt?.toDate ? planData.planApprovedAt.toDate().toISOString() : planData?.planApprovedAt,
    });
  } catch (error) {
    console.error('Error fetching campaign plan:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch campaign plan' },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const body = await request.json();
    const { plan, postDecisions } = body;
    const campaignId = params.campaignId;

    if (!plan) {
      return NextResponse.json(
        { error: 'Plan data is required' },
        { status: 400 }
      );
    }

    // Check if plan has been approved - don't allow updates after approval
    const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
    if (planDoc.exists && planDoc.data()?.planApprovedAt) {
      return NextResponse.json(
        { error: 'Plan has already been approved and cannot be modified' },
        { status: 403 }
      );
    }

    const updateData: {
      plan: typeof plan;
      updatedAt: admin.firestore.FieldValue;
      postDecisions?: typeof postDecisions | null;
    } = {
      plan,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }

    // Save postDecisions if provided
    // Validate and clean postDecisions to ensure only valid decisions for existing posts are saved
    if (postDecisions && typeof postDecisions === 'object' && !Array.isArray(postDecisions)) {
      const cleanedDecisions: Record<string, 'accept' | 'discard'> = {}
      const posts = plan?.posts || []
      
      Object.entries(postDecisions).forEach(([indexStr, decision]) => {
        // Skip if decision is null, undefined, or not a valid string
        if (!decision || typeof decision !== 'string') {
          return
        }
        
        const index = parseInt(indexStr, 10)
        // Only include if:
        // 1. Index is a valid integer
        // 2. Post exists at this index
        // 3. Decision value is valid ('accept' or 'discard')
        if (
          !isNaN(index) &&
          Number.isInteger(index) &&
          index >= 0 &&
          Array.isArray(posts) &&
          index < posts.length &&
          (decision === 'accept' || decision === 'discard')
        ) {
          cleanedDecisions[indexStr] = decision as 'accept' | 'discard'
        }
      })
      
      // Only save if there are valid decisions
      if (Object.keys(cleanedDecisions).length > 0) {
        updateData.postDecisions = cleanedDecisions
      } else {
        // If no valid decisions, explicitly set to null to clear stale data
        updateData.postDecisions = null
      }
    } else if (postDecisions === null || postDecisions === undefined) {
      // Explicitly clear postDecisions if null/undefined is passed
      updateData.postDecisions = null
    }

    await adminDb.collection('campaign_plans').doc(campaignId).set(updateData, { merge: true });

    return NextResponse.json({
      success: true,
      plan,
      postDecisions: postDecisions || null,
    });
  } catch (error) {
    console.error('Error updating campaign plan:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update campaign plan' },
      { status: 500 }
    );
  }
}

