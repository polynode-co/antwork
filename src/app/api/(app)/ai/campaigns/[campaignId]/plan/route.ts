import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { Campaign, BrandDNA } from '@/types/database';
import { VertexAI } from '@google-cloud/vertexai';
import { getPlatformSpecs, isMediaRequired, getRequiredMediaTypes } from '@/lib/platforms/common/media-specs';
import { getConfig } from '@/lib/config';

const adminDb = getAdminDb();

// Initialize Vertex AI (same as posts/generate route)
// Use global endpoint as recommended by Google to reduce 429 errors
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';

const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: 'global',
  apiEndpoint: 'aiplatform.googleapis.com',
});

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
 * Fetch website content using Firecrawl scrape
 * Returns raw content for AI to analyze - more flexible than rigid extraction
 */
async function fetchWebsiteContentWithFirecrawl(website: string): Promise<string | null> {
  try {
    console.log('[Campaign Plan - Firecrawl Fallback] Scraping website content:', website);
    
    // Import Firecrawl
    const Firecrawl = (await import('@mendable/firecrawl-js')).default;
    const apiKey = process.env.FIRECRAWL_API_KEY;
    
    if (!apiKey) {
      console.log('[Campaign Plan - Firecrawl Fallback] FIRECRAWL_API_KEY not configured');
      return null;
    }

    const firecrawl = new Firecrawl({ apiKey });

    // Use Firecrawl scrape (not extract) to get full content
    // Let AI decide what's relevant instead of forcing a schema
    const result = await firecrawl.scrape(website, {
      formats: ['markdown'],
      onlyMainContent: true, // Skip nav, footer, etc.
      timeout: 30000, // 30 seconds
    });

    // Get markdown content
    let content = '';
    if (result && typeof result === 'object') {
      const resultObj = result as { markdown?: string; content?: string };
      content = resultObj.markdown || resultObj.content || '';
    }

    if (content && content.length > 0) {
      // Limit content to first ~3000 chars to avoid token limits
      const truncatedContent = content.substring(0, 3000);
      console.log('[Campaign Plan - Firecrawl Fallback] Successfully scraped website content (' + truncatedContent.length + ' chars)');
      return truncatedContent;
    }

    console.log('[Campaign Plan - Firecrawl Fallback] No content scraped');
    return null;
  } catch (error) {
    console.error('[Campaign Plan - Firecrawl Fallback] Error:', error);
    return null;
  }
}

/**
 * Fetch dynamic website content with two-tier approach:
 * 1. Vertex AI Search (uses RAG tool during generation - no pre-query needed)
 * 2. Firecrawl scrape (provides raw website content for AI to analyze)
 * 
 * This returns raw content instead of structured data, letting the AI
 * decide what information is relevant for the specific generation task.
 */
async function fetchWebsiteContent(workspaceId: string): Promise<{
  content: string;
  source: 'vertex_search' | 'firecrawl';
  dataStoreId?: string; // For Vertex AI Search RAG tool
} | null> {
  try {
    // Get workspace searchConfig and Brand DNA
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) {
      console.log('[Campaign Plan - Website Content] Workspace not found');
      return null;
    }

    const workspace = workspaceDoc.data();
    const searchConfig = workspace?.searchConfig;

    // TIER 1: Use Vertex AI Search RAG (if indexed)
    // Note: We don't pre-query - instead we return the dataStoreId
    // so Gemini can use it as a retrieval tool during generation
    if (searchConfig?.dataStoreId && searchConfig.status === 'indexed') {
      console.log('[Campaign Plan - Website Content] ✓ Tier 1: Vertex AI Search available (will use RAG tool)');
      return {
        content: '', // Empty - will use RAG tool instead
        source: 'vertex_search',
        dataStoreId: searchConfig.dataStoreId,
      };
    }

    console.log('[Campaign Plan - Website Content] Vertex AI Search not ready (status: ' + searchConfig?.status + '), trying Tier 2');

    // TIER 2: Scrape website with Firecrawl (if website available)
    const brandDnaQuery = await adminDb.collection('brand_dna').doc(workspaceId).get();
    if (brandDnaQuery.exists) {
      const brandDna = brandDnaQuery.data();
      const website = brandDna?.brandIdentity?.website;

      if (website) {
        console.log('[Campaign Plan - Website Content] Tier 2: Scraping website with Firecrawl');
        const scrapedContent = await fetchWebsiteContentWithFirecrawl(website);
        
        if (scrapedContent) {
          console.log('[Campaign Plan - Website Content] ✓ Tier 2 Success: Using Firecrawl scraped content');
          return {
            content: scrapedContent,
            source: 'firecrawl',
          };
        }
      }
    }

    // No website content available
    console.log('[Campaign Plan - Website Content] No website content available (will use only Brand DNA)');
    return null;
  } catch (error) {
    console.error('[Campaign Plan - Website Content] Error fetching website content:', error);
    return null;
  }
}

/**
 * Format platform media specifications for prompt
 * This helps the AI understand what media types each platform accepts
 */
function formatPlatformMediaSpecsForPrompt(platforms: string[]): string {
  const parts: string[] = []
  
  for (const platform of platforms) {
    const specs = getPlatformSpecs(platform.toLowerCase())
    if (!specs) continue
    
    const mediaTypes: string[] = []
    const requiredTypes: string[] = []
    
    // Collect supported media types
    if (specs.mediaTypes.image) {
      mediaTypes.push('image')
      if (specs.mediaTypes.image.required) {
        requiredTypes.push('image')
      }
    }
    if (specs.mediaTypes.video) {
      mediaTypes.push('video')
      if (specs.mediaTypes.video.required) {
        requiredTypes.push('video')
      }
    }
    if (specs.mediaTypes.document) {
      mediaTypes.push('document')
      if (specs.mediaTypes.document.required) {
        requiredTypes.push('document')
      }
    }
    if (specs.mediaTypes.gif) {
      mediaTypes.push('gif')
      if (specs.mediaTypes.gif.required) {
        requiredTypes.push('gif')
      }
    }
    
    const platformInfo: string[] = []
    platformInfo.push(`- ${specs.displayName} (${platform}):`)
    
    if (mediaTypes.length > 0) {
      platformInfo.push(`  * Supported media types: ${mediaTypes.join(', ')}`)
    } else {
      platformInfo.push(`  * Supported media types: none (text-only)`)
    }
    
    if (requiredTypes.length > 0) {
      platformInfo.push(`  * REQUIRED media types: ${requiredTypes.join(', ')} (posts MUST include ${requiredTypes.join(' or ')})`)
    } else {
      platformInfo.push(`  * Media required: No (text-only posts are supported)`)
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
  postStructure: string[]; // e.g., ["Hook → Value → CTA"]
  format: string | string[]; // Single selection (string) or array for backward compatibility
  theme: string[]; // e.g., ["Product Education", "Industry Insights"]
  platforms: string[]; // e.g., ["x", "linkedin"]
  length: string; // e.g., "Medium (1-2 paragraphs)"
  targetAudience: string[]; // Subset of main target audience
  primaryPurpose: string[]; // e.g., ["Educate", "Inspire"] - Legacy field, kept for backward compatibility
  toneOfVoice: string[]; // e.g., ["Professional", "Friendly"] - Legacy field, kept for backward compatibility
  goal?: string; // New field: replaces primaryPurpose - must be one of: 'Entertain', 'Educate', 'Start a conversation', 'Build authority', 'Promote (soft)', 'Promote (direct)'
  voice?: string; // New field: replaces toneOfVoice - must be one of: 'Founder-to-founder', 'Expert', 'Casual', 'Bold / opinionated', 'Calm & reflective'
  includeHashtags?: boolean; // Whether to include hashtags in the post
  postFocus?: string; // Free text (1-2 sentences) describing the post focus
  topics?: string[]; // Proposed topics for this post focus based on campaign goals and brand data
}

interface CampaignPlan {
  posts: PlannedPost[];
  description: string; // Overall campaign description
  estimatedPosts: number;
}

// Goal options matching plan page
const GOAL_OPTIONS = [
  'Entertain',
  'Educate',
  'Start a conversation',
  'Build authority',
  'Promote (soft)',
  'Promote (direct)',
]

// Voice options matching plan page
const VOICE_OPTIONS = [
  'Founder-to-founder',
  'Expert',
  'Casual',
  'Bold / opinionated',
  'Calm & reflective',
]

/**
 * Map campaign goal/purpose to plan page goal option
 * Maps common campaign goals to the standardized goal options
 */
function mapToGoalOption(campaignGoal: string): string {
  const goalLower = campaignGoal.toLowerCase().trim()
  
  // Direct matches
  if (goalLower.includes('entertain') || goalLower === 'entertain') return 'Entertain'
  if (goalLower.includes('educate') || goalLower === 'educate') return 'Educate'
  if (goalLower.includes('conversation') || goalLower.includes('start a conversation')) return 'Start a conversation'
  if (goalLower.includes('authority') || goalLower.includes('build authority')) return 'Build authority'
  if (goalLower.includes('promote') && goalLower.includes('soft')) return 'Promote (soft)'
  if (goalLower.includes('promote') && goalLower.includes('direct')) return 'Promote (direct)'
  if (goalLower.includes('promote')) return 'Promote (soft)' // Default promote to soft
  
  // Semantic mappings
  if (goalLower.includes('sell') || goalLower.includes('sales')) return 'Promote (direct)'
  if (goalLower.includes('awareness') || goalLower.includes('brand')) return 'Build authority'
  if (goalLower.includes('lead') || goalLower.includes('generate')) return 'Promote (soft)'
  if (goalLower.includes('community') || goalLower.includes('engage')) return 'Start a conversation'
  if (goalLower.includes('inspire') || goalLower.includes('motivate')) return 'Educate'
  if (goalLower.includes('showcase') || goalLower.includes('product')) return 'Promote (soft)'
  
  // Default fallback
  return 'Educate'
}

/**
 * Map campaign toneOfVoice to plan page voice option
 * Maps common tone values to the standardized voice options
 */
function mapToVoiceOption(tone: string): string {
  const toneLower = tone.toLowerCase().trim()
  
  // Direct matches
  if (toneLower.includes('founder') || toneLower.includes('founder-to-founder')) return 'Founder-to-founder'
  if (toneLower.includes('expert') || toneLower.includes('authoritative')) return 'Expert'
  if (toneLower.includes('casual') || toneLower.includes('friendly') || toneLower.includes('conversational')) return 'Casual'
  if (toneLower.includes('bold') || toneLower.includes('opinionated') || toneLower.includes('strong')) return 'Bold / opinionated'
  if (toneLower.includes('calm') || toneLower.includes('reflective') || toneLower.includes('empathetic')) return 'Calm & reflective'
  
  // Semantic mappings
  if (toneLower.includes('professional')) return 'Expert'
  if (toneLower.includes('playful') || toneLower.includes('fun')) return 'Casual'
  if (toneLower.includes('inspirational') || toneLower.includes('motivational')) return 'Calm & reflective'
  if (toneLower.includes('educational')) return 'Expert'
  
  // Default fallback
  return 'Expert'
}

// Helper function to calculate posting dates based on posting frequency
function calculatePostingDates(
  startDate: Date,
  endDate: Date,
  postingFrequency: string
): Date[] {
  const dates: Date[] = [];
  const start = new Date(startDate);
  const end = new Date(endDate);
  
  // Calculate total days in campaign
  const totalDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  
  // Parse posting frequency to determine number of posts
  const freqLower = postingFrequency.toLowerCase();
  let numberOfPosts = 1;
  
  if (freqLower.includes('multiple times per day') || freqLower.includes('multiple')) {
    // 2 posts per day
    numberOfPosts = totalDays * 2;
  } else if (freqLower.includes('once per day') || freqLower.includes('daily')) {
    // 1 post per day
    numberOfPosts = totalDays;
  } else if (freqLower.includes('3-5 times per week') || freqLower.includes('3-5')) {
    // ~4 posts per week
    numberOfPosts = Math.ceil((totalDays / 7) * 4);
  } else if (freqLower.includes('2-3 times per week') || freqLower.includes('2-3')) {
    // ~2.5 posts per week
    numberOfPosts = Math.ceil((totalDays / 7) * 2.5);
  } else if (freqLower.includes('once per week') || freqLower.includes('weekly')) {
    // 1 post per week
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 7));
  } else if (freqLower.includes('few times per month') || freqLower.includes('monthly')) {
    // ~3 posts per month
    numberOfPosts = Math.ceil((totalDays / 30) * 3);
  } else if (freqLower.includes('bi-weekly')) {
    // 1 post every 2 weeks
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 14));
  } else {
    // Default: weekly
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 7));
  }
  
  // Ensure at least 1 post
  numberOfPosts = Math.max(1, numberOfPosts);
  
  // Distribute posts evenly across the date range
  if (numberOfPosts === 1) {
    // Single post in the middle of the campaign
    const midDate = new Date(start.getTime() + (end.getTime() - start.getTime()) / 2);
    midDate.setHours(9, 0, 0, 0);
    dates.push(midDate);
  } else {
    // Distribute posts evenly across the date range
    const interval = (end.getTime() - start.getTime()) / (numberOfPosts - 1);
    for (let i = 0; i < numberOfPosts; i++) {
      const postDate = new Date(start.getTime() + (interval * i));
      postDate.setHours(9, 0, 0, 0);
      // Only add if within date range
      if (postDate >= start && postDate <= end) {
        dates.push(postDate);
      }
    }
  }
  
  // Sort dates chronologically
  dates.sort((a, b) => a.getTime() - b.getTime());
  
  return dates;
}

export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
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

    // Fetch the campaign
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
      return NextResponse.json(
        { error: campaignValidationError },
        { status: 400 }
      );
    }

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
    const postingDates = calculatePostingDates(
      campaign.startDate,
      campaign.endDate,
      postingFrequency
    );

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

    // Get available content formats from campaign settings
    // Support both old format names (Text, Image) and new format names (Text-only, Text+Image)
    const rawFormats = Array.isArray(campaign.settings?.contentFormats) && campaign.settings.contentFormats.length > 0
      ? campaign.settings.contentFormats
      : ['Text-only'] // Default to Text-only if no formats specified
    
    // Normalize format names: convert old names to new names, filter out disabled formats
    const normalizedFormats = rawFormats.map(f => {
      // Convert old format names to new format names
      if (f === 'Text') return 'Text-only';
      if (f === 'Image') return 'Text+Image'; // Image alone becomes Text+Image
      return f;
    });
    
    // Filter out disabled formats (Video) and only allow Text-only and Text+Image
    const availableFormats = normalizedFormats.filter(f => 
      f === 'Text-only' || f === 'Text+Image'
    );
    
    // If no valid format found after filtering, default to Text-only
    if (availableFormats.length === 0) {
      availableFormats.push('Text-only')
    }

    // Check if Text+Image format is selected
    const hasTextImageFormat = availableFormats.includes('Text+Image')
    const hasTextOnlyFormat = availableFormats.includes('Text-only')
    
    // Validate platform compatibility with content formats using media-specs.ts
    const requestedPlatformsList = Array.isArray(requestedPlatforms) 
      ? requestedPlatforms 
      : (campaign.settings?.platforms || [])
    
    // Filter platforms based on format requirements
    const compatiblePlatforms = requestedPlatformsList.filter((platform: string) => {
      const platformLower = platform.toLowerCase()
      const specs = getPlatformSpecs(platformLower)
      
      if (!specs) return false // Unknown platform, exclude it
      
      // If Text+Image format is selected, check if platform supports images
      if (hasTextImageFormat) {
        // Check if platform requires media and what type
        const requiredTypes = getRequiredMediaTypes(platformLower)
        
        // If platform requires video only, it's not compatible with Text+Image
        if (requiredTypes.length > 0 && requiredTypes.every(t => t === 'video')) {
          return false // Platform requires video, but we're generating images
        }
        
        // Platform supports images (or doesn't require media), so it's compatible
        return true
      }
      
      // For Text-only format, check if platform requires media
      if (hasTextOnlyFormat) {
        const requiresMedia = isMediaRequired(platformLower)
        
        // If platform requires media and we're only generating text, exclude it
        if (requiresMedia) {
          return false
        }
      }
      
      return true // Platform is compatible
    })
    
    // If no compatible platforms found, use all requested platforms (fallback)
    const finalPlatforms = compatiblePlatforms.length > 0 ? compatiblePlatforms : requestedPlatformsList
    
    // Log platform filtering for debugging
    if (compatiblePlatforms.length !== requestedPlatformsList.length) {
      console.log('Platform filtering based on content format:', {
        requestedPlatforms: requestedPlatformsList,
        compatiblePlatforms,
        hasTextImageFormat,
        hasTextOnlyFormat,
        availableFormats
      })
    }
    
    // Check if "Mix" is selected
    const hasMix = Array.isArray(campaign.settings?.contentLength) 
      ? campaign.settings.contentLength.includes('Mix')
      : campaign.settings?.contentLength === 'Mix'
    
    // Get content length options (now an array) and filter out "Mix" and "All lengths"
    let contentLengthOptions = Array.isArray(campaign.settings?.contentLength) 
      ? campaign.settings.contentLength.filter(l => l !== 'Mix' && l !== 'All lengths')
      : (campaign.settings?.contentLength && campaign.settings.contentLength !== 'Mix' && campaign.settings.contentLength !== 'All lengths')
        ? [campaign.settings.contentLength]
        : ['Medium (1-2 paragraphs)']
    
    // If "Mix" is selected, use Short, Medium, Long as options
    if (hasMix) {
      contentLengthOptions = [
        'Short (2-3 sentences)',
        'Medium (1-2 paragraphs)',
        'Long (3+ paragraphs)'
      ]
    }
    
    // If "All lengths" was selected (or if no valid options), use all available length options
    const hasAllLengths = Array.isArray(campaign.settings?.contentLength) 
      ? campaign.settings.contentLength.includes('All lengths')
      : campaign.settings?.contentLength === 'All lengths'
    
    if (hasAllLengths || (!hasMix && contentLengthOptions.length === 0)) {
      // Use all available length options when "All lengths" is selected
      contentLengthOptions = [
        'Very Short (1-2 sentences)',
        'Short (2-3 sentences)',
        'Medium (1-2 paragraphs)',
        'Long (3+ paragraphs)'
      ]
    }
    
    
    // Function to randomly select a length from available options
    // If "Mix" is selected, randomly choose from Short, Medium, or Long (excluding Very Short)
    const getRandomLength = () => {
      return contentLengthOptions[Math.floor(Math.random() * contentLengthOptions.length)]
    }

    // Prepare context for Gemini - include all form data
    const campaignContext = {
      name: campaign.name,
      description: campaign.description || '',
      startDate: campaign.startDate.toISOString(),
      endDate: campaign.endDate.toISOString(),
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
      contentTheme: Array.isArray(campaign.settings?.contentTheme)
        ? campaign.settings.contentTheme.join(', ')
        : campaign.settings?.contentTheme || '',
      keyMessages: campaign.settings?.keyMessages || '',
      doNotMention: campaign.settings?.doNotMention || '',
      contentPurpose: Array.isArray(campaign.settings?.contentPurpose) 
        ? campaign.settings.contentPurpose.join(', ') 
        : campaign.settings?.contentPurpose || '',
      contentPurposeArray: Array.isArray(campaign.settings?.contentPurpose) 
        ? campaign.settings.contentPurpose 
        : [],
      toneOfVoice: Array.isArray(campaign.settings?.toneOfVoice)
        ? campaign.settings.toneOfVoice.join(', ')
        : campaign.settings?.toneOfVoice || '',
      postStructure: Array.isArray(campaign.settings?.postStructure)
        ? campaign.settings.postStructure.join(', ')
        : campaign.settings?.postStructure || '',
      contentFormats: availableFormats.join(', '),
      availableFormats: availableFormats, // Keep as array for validation
      contentLength: hasMix 
        ? 'Mix (randomly assign Short, Medium, or Long to each post)' 
        : contentLengthOptions.join(', '), // Show all options in context
      contentLengthOptions: contentLengthOptions, // Keep as array for random selection
      postingFrequency: campaign.settings?.postingFrequency || campaign.postFrequency || 'weekly',
      platforms: finalPlatforms.length > 0 ? finalPlatforms : (requestedPlatformsList || campaign.settings?.platforms || []),
      numberOfPosts: postingDates.length,
    };

    // Try to fetch website content for additional brand context
    const websiteContent = await fetchWebsiteContent(workspaceId);

    // Build brand context - only use brand name from Brand DNA (for identification)
    // All content guidelines come from campaign settings only
    const brandContext = {
      brandName: brandDna.brandIdentity?.brandName || '',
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

    // Generate plan using Vertex AI (same as posts/generate route)
    const model = vertexAI.getGenerativeModel({
      model: 'gemini-3-flash-preview',
    });

    const prompt = `You are a social media campaign strategist. Create a detailed campaign plan for ${brandContext.brandName}.

${websiteContent?.source === 'vertex_search' && websiteContent.dataStoreId ? `
INFORMATION SOURCE:
You have access to the brand's complete website via Vertex AI Search (datastore ID: ${websiteContent.dataStoreId}). 
Use it to find relevant brand information, products, services, or any details that help create a comprehensive campaign plan.
Query the website whenever you need specific information not provided in the sections below.
` : ''}
${websiteContent?.source === 'firecrawl' && websiteContent.content ? `
WEBSITE CONTENT (Additional Context):
Below is content from the brand's website. Use this to find relevant information for the campaign:
---
${websiteContent.content}
---
` : ''}

CRITICAL RULE: You MUST ONLY use information from the sections below${websiteContent ? ' AND the website content/tool provided above' : ''}. DO NOT invent, fabricate, or make up ANY information including: target audience characteristics, products, customers, metrics, news, or content themes.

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
${campaignContext.contentTheme ? `- Content Themes: ${campaignContext.contentTheme}` : '- Content Themes: Not provided'}
${campaignContext.contentPurpose ? `- Content Purpose: ${campaignContext.contentPurpose}` : '- Content Purpose: Not provided'}
${campaignContext.toneOfVoice ? `- Tone of Voice: ${campaignContext.toneOfVoice}` : '- Tone of Voice: Not provided'}
${campaignContext.postStructure ? `- Post Structure: ${campaignContext.postStructure}` : '- Post Structure: Not provided'}
${campaignContext.contentFormats ? `- Content Formats: ${campaignContext.contentFormats}` : '- Content Formats: Not provided'}
${campaignContext.contentLength ? `- Content Length: ${campaignContext.contentLength}` : '- Content Length: Not provided'}
${campaignContext.keyMessages ? `- Key Messages: ${campaignContext.keyMessages}` : '- Key Messages: Not provided'}
${campaignContext.doNotMention ? `- Topics to Avoid: ${campaignContext.doNotMention}` : '- Topics to Avoid: Not provided'}

CRITICAL: Follow ONLY these content guidelines. DO NOT add messages or topics not explicitly provided.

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

POSTING DATES (${postingDates.length} dates):
${postingDates.map((date, idx) => `${idx + 1}. ${date.toISOString()}`).join('\n')}

EXISTING POSTS (to avoid conflicts):
${existingPosts.map((post, idx) => `${idx + 1}. ${post.scheduledFor.toISOString()} on ${post.platforms.join(', ')}`).join('\n')}

Create a strategic campaign plan with the following structure:

1. Campaign Goals: ${campaignContext.description ? `Use this exact description: "${campaignContext.description}"` : 'A brief description of the campaign and approach.'}

2. Post Schedule: For each of the ${campaignContext.numberOfPosts} posting dates, provide labels/categories:
   - scheduledFor: ISO date string (must match one of the posting dates)
   - suggestedTime: HH:MM format (consider optimal posting times for each platform)
   - postStructure: Array of 1-3 post structures from: ${campaignContext.postStructure || 'Hook → Value → CTA, Story → Lesson → Invite, Problem → Solution → Benefit, Question → Insight → Call to Action, Fact → Explanation → Takeaway, Tip → Why it Works → CTA, Quote → Reflection → Engagement, Hook → Story → CTA, Problem → Agitation → Solution (PAS), Before → After → Bridge (BAB)'}
   - format: Single content format (string, not array). CRITICAL: You MUST ONLY use formats from this list: ${availableFormats.map(f => `"${f}"`).join(', ')}. Do NOT use "Video", "Carousel", or any other format. Use exactly one of: ${availableFormats.map(f => `"${f}"`).join(' or ')}.
   - theme: Array of 1-2 themes from: ${campaignContext.contentTheme || 'Product Education, Industry Insights, Customer Stories, Behind-the-scenes, Tips & How-tos, Company News, Case Studies, Trends & Analysis'}
   - platforms: Array of platform names from: ${campaignContext.platforms.join(', ')}. CRITICAL: When assigning platforms to posts, you MUST use the Platform Media Specifications above to determine compatibility:
     ${hasTextImageFormat ? '* For "Text+Image" format posts: Check the Platform Media Specifications above. Assign to platforms that support "image" media type. Do NOT assign to platforms that ONLY support "video" (like YouTube Shorts, TikTok).' : ''}
     ${availableFormats.includes('Text-only') ? '* For "Text-only" format posts: Check the Platform Media Specifications above. ONLY assign to platforms where "Media required: No" (text-only posts are supported). DO NOT assign to platforms that have "REQUIRED media types" (like Instagram, Pinterest, YouTube Shorts, TikTok).' : ''}
     * ALWAYS reference the Platform Media Specifications section above when making platform assignments
     * Distribute posts across different platforms to maximize reach while respecting media type compatibility
   - length: Content length. MUST be one of: ${campaignContext.contentLengthOptions.map(l => `"${l}"`).join(', ')}. ${hasMix ? 'CRITICAL: You MUST randomly assign different lengths to different posts. Each post should have a DIFFERENT length - vary between Short, Medium, and Long across all posts. Do NOT use the same length for all posts.' : 'Randomly vary the length across posts to create diversity.'} Do NOT use "Mix" or any other value.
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
   - toneOfVoice: Array of 1-2 tones from: ${campaignContext.toneOfVoice || 'Professional, Casual, Friendly, Authoritative, Conversational, Playful, Inspirational, Educational, Empathetic, Bold'}
   - goal: REQUIRED - Single goal value (string, not array). MUST be one of: ${GOAL_OPTIONS.map(g => `"${g}"`).join(', ')}. 
     CRITICAL: Map the post's primaryPurpose to the closest matching goal option:
     * "Educate" or educational purposes → "Educate"
     * "Entertain" or entertainment purposes → "Entertain"
     * Community building, engagement → "Start a conversation"
     * Brand awareness, thought leadership → "Build authority"
     * Soft promotion, lead generation, showcasing → "Promote (soft)"
     * Direct sales, selling → "Promote (direct)"
     * Distribute goals evenly across posts based on the campaign purposes provided above
   - voice: REQUIRED - Single voice value (string, not array). MUST be one of: ${VOICE_OPTIONS.map(v => `"${v}"`).join(', ')}.
     CRITICAL: Map the post's toneOfVoice to the closest matching voice option:
     * Professional, Authoritative, Expert, Educational → "Expert"
     * Casual, Friendly, Conversational, Playful → "Casual"
     * Bold, Strong, Opinionated → "Bold / opinionated"
     * Calm, Reflective, Empathetic, Inspirational → "Calm & reflective"
     * Founder-focused content → "Founder-to-founder"
     * Use the campaign's toneOfVoice setting: ${campaignContext.toneOfVoice || 'Not provided - default to "Expert"'}
     * Distribute voices evenly across posts, but prioritize matching the campaign's toneOfVoice setting
   - includeHashtags: Boolean indicating whether to include hashtags in this post${campaign.settings?.includeHashtags === 'never' ? '. MUST be false' : campaign.settings?.includeHashtags === 'always' ? '. MUST be true' : '. Set to true or false based on whether hashtags are appropriate for this post'}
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
      "scheduledFor": "2024-01-15T09:00:00.000Z",
      "suggestedTime": "09:00",
      "postStructure": ["Hook → Value → CTA"],
      "format": ["Text-only"],
      "theme": ["Product Education"],
      "platforms": ["x", "linkedin"],
      "length": "${getRandomLength()}",
      "targetAudience": ["Young professionals"],
      "primaryPurpose": ["Educate"],
      "toneOfVoice": ["Professional"],
      "goal": "Educate",
      "voice": "Expert",
      "includeHashtags": true,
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
- Vary posting times based on platform best practices
- Vary targetAudience segments to reach different parts of the main target audience
- Each post must have a unique scheduledFor date matching one of the posting dates provided
- All label arrays should have 1-2 items (except platforms which can have multiple)
- Make sure each post has at least one platform assigned
- CRITICAL FORMAT REQUIREMENT: The format field MUST use one of these formats: ${availableFormats.map(f => `"${f}"`).join(' or ')}. You MUST NEVER use "Video", "Carousel", or any other format. These formats are not supported. Every single post must have format: ${availableFormats.length === 1 ? `["${availableFormats[0]}"]` : `one of ${availableFormats.map(f => `["${f}"]`).join(' or ')}`}.
- CRITICAL: length field MUST be one of: ${campaignContext.contentLengthOptions.map(l => `"${l}"`).join(', ')}. ${hasMix ? 'YOU MUST assign DIFFERENT lengths to DIFFERENT posts. Vary between Short, Medium, and Long across all posts. Do NOT use the same length for multiple posts - ensure variety!' : 'Randomly vary the length across different posts.'} Never use "Mix" or any other value.`;

    // Generate content with Vertex AI (with optional grounding)
    const generateConfig: {
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
      generationConfig: {
        temperature: number;
        maxOutputTokens: number;
        topP: number;
        topK: number;
      };
      tools?: Array<{ retrieval: { vertexAiSearch: { datastore: string } } }>;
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
    };

    // Add grounding if Vertex AI Search is available (Tier 1)
    if (useGrounding && websiteContent?.source === 'vertex_search' && websiteContent.dataStoreId) {
      const config = getConfig();
      const dataStorePath = `projects/${config.projectId}/locations/${process.env.VERTEX_AI_SEARCH_LOCATION || 'global'}/collections/default_collection/dataStores/${websiteContent.dataStoreId}`;
      generateConfig.tools = [
        {
          retrieval: {
            vertexAiSearch: {
              datastore: dataStorePath,
            },
          },
        },
      ];
      console.log(`[Campaign Plan] Enabling Vertex AI Search grounding with datastore: ${dataStorePath}`);
    }

    const result = await model.generateContent(generateConfig);

    const response = result.response;
    const generatedText = response.candidates?.[0]?.content?.parts?.[0]?.text || '';
    
    if (!generatedText) {
      throw new Error('No content generated from Gemini');
    }

    const text = generatedText;

    // Parse JSON from response (may have markdown code blocks)
    let planJson: CampaignPlan;
    try {
      // Try to extract JSON from markdown code blocks if present
      const jsonMatch = text.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/) || text.match(/(\{[\s\S]*\})/);
      const jsonString = jsonMatch ? jsonMatch[1] : text;
      planJson = JSON.parse(jsonString);
    } catch {
      console.error('Failed to parse Gemini response:', text);
      // Fallback: create a basic plan structure with labels
      // Include custom post structures from campaign settings
      const customStructures = Array.isArray(campaign.settings?.postStructure) && campaign.settings.postStructure.length > 0
        ? campaign.settings.postStructure
        : campaign.settings?.postStructure
          ? [campaign.settings.postStructure]
          : []
      // Flatten to ensure all items are strings
      const flattenedCustomStructures = customStructures.flat().filter((s): s is string => typeof s === 'string')
      const defaultStructures: string[] = Array.from(new Set([
        'Hook → Value → CTA',
        'Story → Lesson → Invite',
        'Problem → Solution → Benefit',
        ...flattenedCustomStructures
      ]))
      
      // Include custom themes from campaign settings (handle both string and array formats)
      const customThemes = Array.isArray(campaign.settings?.contentTheme) && campaign.settings.contentTheme.length > 0
        ? campaign.settings.contentTheme
        : campaign.settings?.contentTheme
          ? typeof campaign.settings.contentTheme === 'string'
            ? campaign.settings.contentTheme.split(',').map(t => t.trim()).filter(t => t)
            : [campaign.settings.contentTheme]
          : []
      // Flatten to ensure all items are strings
      const flattenedCustomThemes = customThemes.flat().filter((s): s is string => typeof s === 'string')
      const defaultThemes: string[] = flattenedCustomThemes.length > 0
        ? flattenedCustomThemes
        : ['Product Education', 'Industry Insights']
      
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
          suggestedTime: '09:00',
          postStructure: [defaultStructures[idx % defaultStructures.length]],
          format: availableFormats.length === 1 ? [availableFormats[0]] : ['Text-only'], // Use available formats or default to Text-only
          theme: [defaultThemes[idx % defaultThemes.length]],
          platforms: requestedPlatforms || campaign.settings?.platforms || ['x'],
          length: getRandomLength(),
          targetAudience: [campaign.settings?.targetAudience || 'General audience'],
          primaryPurpose: [defaultPurposes[idx % defaultPurposes.length]],
          toneOfVoice: [defaultTones[idx % defaultTones.length]],
          goal: mapToGoalOption(defaultPurposes[idx % defaultPurposes.length]),
          voice: mapToVoiceOption(defaultTones[idx % defaultTones.length]),
          postFocus: undefined, // Will be generated by AI in normal flow
          topics: undefined, // Will be generated by AI in normal flow
        })),
        estimatedPosts: postingDates.length,
      };
    }

    // Validate and enhance the plan
    // Include custom post structures from campaign settings
    const customStructures = Array.isArray(campaign.settings?.postStructure) && campaign.settings.postStructure.length > 0
      ? campaign.settings.postStructure
      : campaign.settings?.postStructure
        ? [campaign.settings.postStructure]
        : []
    // Flatten to ensure all items are strings
    const flattenedCustomStructures = customStructures.flat().filter((s): s is string => typeof s === 'string')
    const defaultStructures: string[] = Array.from(new Set([
      'Hook → Value → CTA',
      'Story → Lesson → Invite',
      'Problem → Solution → Benefit',
      ...flattenedCustomStructures
    ]))
    
    // Include custom themes from campaign settings (handle both string and array formats)
    const customThemes = Array.isArray(campaign.settings?.contentTheme) && campaign.settings.contentTheme.length > 0
      ? campaign.settings.contentTheme
      : campaign.settings?.contentTheme
        ? typeof campaign.settings.contentTheme === 'string'
          ? campaign.settings.contentTheme.split(',').map(t => t.trim()).filter(t => t)
          : [campaign.settings.contentTheme]
        : []
    // Flatten to ensure all items are strings
    const flattenedCustomThemes = customThemes.flat().filter((s): s is string => typeof s === 'string')
    const defaultThemes: string[] = flattenedCustomThemes.length > 0
      ? flattenedCustomThemes
      : ['Product Education', 'Industry Insights']
    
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
    
    // Determine agreed platforms from campaign settings or request (use filtered compatible platforms)
    const agreedPlatforms = finalPlatforms.length > 0 ? finalPlatforms : (requestedPlatformsList || campaign.settings?.platforms || ['x'])
    
    // Get purposes from campaign settings
    // Since purposes are now entered as separate chips (array), use them directly
    let purposesToDistribute: string[] = []
    if (Array.isArray(campaign.settings?.contentPurpose) && campaign.settings.contentPurpose.length > 0) {
      // Use purposes directly - they're already separated by the user
      purposesToDistribute = campaign.settings.contentPurpose.filter((p): p is string => typeof p === 'string' && p.trim() !== '')
    } else if (campaign.settings?.contentPurpose) {
      // Legacy support: if it's a string, split by comma
      const contentPurposeStr = typeof campaign.settings.contentPurpose === 'string' 
        ? campaign.settings.contentPurpose 
        : String(campaign.settings.contentPurpose)
      purposesToDistribute = contentPurposeStr.split(',').map((p: string) => p.trim()).filter((p: string) => p.length > 0)
    } else {
      // Fallback to defaults
      purposesToDistribute = defaultPurposes
    }
    
    if (!planJson.posts || !Array.isArray(planJson.posts)) {
      planJson.posts = postingDates.map((date, idx) => ({
        scheduledFor: date.toISOString(),
        suggestedTime: '09:00',
        postStructure: [defaultStructures[idx % defaultStructures.length]],
        format: ['Text'], // Always use Text format only
        theme: [defaultThemes[idx % defaultThemes.length]],
        platforms: agreedPlatforms,
        length: getRandomLength(),
        targetAudience: [campaign.settings?.targetAudience || 'General audience'],
        primaryPurpose: [purposesToDistribute[idx % purposesToDistribute.length]],
        toneOfVoice: [defaultTones[idx % defaultTones.length]],
        goal: mapToGoalOption(purposesToDistribute[idx % purposesToDistribute.length]),
        voice: mapToVoiceOption(defaultTones[idx % defaultTones.length]),
        postFocus: undefined, // Will be generated by AI in normal flow
        topics: undefined, // Will be generated by AI in normal flow
      }));
    }

    // Ensure all posts have required fields with proper structure
    planJson.posts = planJson.posts.map((post, idx) => {
      // Get the format for this post (handle both string and array for backward compatibility)
      const postFormat = typeof post.format === 'string' && post.format.trim() !== ''
        ? post.format.trim()
        : Array.isArray(post.format) && post.format.length > 0
        ? post.format[0]
        : availableFormats[0] || 'Text-only'
      
      const postHasTextImage = postFormat === 'Text+Image' || postFormat.toLowerCase().includes('image')
      const postHasTextOnly = postFormat === 'Text-only' || postFormat.toLowerCase() === 'text'
      
      // Filter post platforms to only include agreed platforms AND validate format compatibility
      let postPlatforms: string[]
      if (Array.isArray(post.platforms) && post.platforms.length > 0) {
        // Filter to only include platforms that were agreed upon AND are compatible with the post format
        postPlatforms = post.platforms.filter(p => {
          // Must be in agreed platforms
          if (!agreedPlatforms.includes(p)) return false
          
          // Validate format compatibility using media-specs.ts
          const platformLower = p.toLowerCase()
          const specs = getPlatformSpecs(platformLower)
          if (!specs) return false
          
          // If post has Text+Image format, check if platform supports images
          if (postHasTextImage) {
            const requiredTypes = getRequiredMediaTypes(platformLower)
            // If platform requires video only, exclude it
            if (requiredTypes.length > 0 && requiredTypes.every(t => t === 'video')) {
              return false
            }
            return true // Platform supports images or doesn't require media
          }
          
          // If post has Text-only format, check if platform requires media
          if (postHasTextOnly) {
            const requiresMedia = isMediaRequired(platformLower)
            if (requiresMedia) {
              return false // Platform requires media, but post is text-only
            }
            return true
          }
          
          return true
        })
        
        // If filtering removed all platforms, use compatible platforms from agreed platforms
        if (postPlatforms.length === 0) {
          // Filter agreed platforms based on post format
          postPlatforms = agreedPlatforms.filter(p => {
            const platformLower = p.toLowerCase()
            const specs = getPlatformSpecs(platformLower)
            if (!specs) return false
            
            if (postHasTextImage) {
              const requiredTypes = getRequiredMediaTypes(platformLower)
              return !(requiredTypes.length > 0 && requiredTypes.every(t => t === 'video'))
            }
            
            if (postHasTextOnly) {
              return !isMediaRequired(platformLower)
            }
            
            return true
          })
          
          // If still no platforms, use all agreed platforms as fallback
          if (postPlatforms.length === 0) {
            postPlatforms = agreedPlatforms
          }
        }
      } else {
        // No platforms specified, use compatible platforms from agreed platforms based on format
        postPlatforms = agreedPlatforms.filter(p => {
          const platformLower = p.toLowerCase()
          const specs = getPlatformSpecs(platformLower)
          if (!specs) return false
          
          if (postHasTextImage) {
            const requiredTypes = getRequiredMediaTypes(platformLower)
            return !(requiredTypes.length > 0 && requiredTypes.every(t => t === 'video'))
          }
          
          if (postHasTextOnly) {
            return !isMediaRequired(platformLower)
          }
          
          return true
        })
        
        // If no compatible platforms, use all agreed platforms as fallback
        if (postPlatforms.length === 0) {
          postPlatforms = agreedPlatforms
        }
      }
      
      return {
        scheduledFor: post.scheduledFor || postingDates[idx]?.toISOString() || new Date().toISOString(),
        suggestedTime: post.suggestedTime || '09:00',
        postStructure: Array.isArray(post.postStructure) && post.postStructure.length > 0
          ? post.postStructure
          : [defaultStructures[idx % defaultStructures.length]],
        format: (() => {
          // Handle both string and array formats (backward compatibility)
          const formatValue = typeof post.format === 'string' 
            ? post.format.trim() 
            : Array.isArray(post.format) && post.format.length > 0
            ? post.format[0]
            : null
          
          if (formatValue) {
            // Normalize format name to match available formats (case-insensitive, handle variations)
            const normalized = formatValue.trim()
            
            // Try exact match first for new format names
            if (normalized === 'Text-only' || normalized === 'Text+Image') {
              return normalized
            }
            // Try exact match for old format names and convert them
            if (normalized === 'Text') {
              return 'Text-only'
            }
            if (normalized === 'Image') {
              return 'Text+Image'
            }
            // Try case-insensitive match
            const lowerNormalized = normalized.toLowerCase()
            if (lowerNormalized === 'text-only' || lowerNormalized === 'text+image') {
              return normalized.charAt(0).toUpperCase() + normalized.slice(1).replace('text-only', 'Text-only').replace('text+image', 'Text+Image')
            }
            if (lowerNormalized === 'text') {
              return 'Text-only'
            }
            if (lowerNormalized === 'image') {
              return 'Text+Image'
            }
            // Handle common variations
            const variations: Record<string, string> = {
              'text': 'Text-only',
              'text post': 'Text-only',
              'text only': 'Text-only',
              'text-only': 'Text-only',
              'image': 'Text+Image',
              'text image': 'Text+Image',
              'text+image': 'Text+Image',
              'text and image': 'Text+Image',
            }
            if (variations[lowerNormalized]) {
              return variations[lowerNormalized]
            }
            // Reject any format that's not supported
            if (normalized.toLowerCase().includes('video') || 
                normalized.toLowerCase().includes('carousel')) {
              return 'Text-only' // Fallback to Text-only for unsupported formats
            }
          }
          // Fallback to Text-only
          return 'Text-only'
        })(),
        theme: Array.isArray(post.theme) && post.theme.length > 0
          ? post.theme
          : [defaultThemes[idx % defaultThemes.length]],
        platforms: postPlatforms,
        length: (post.length && post.length !== 'Mix' && contentLengthOptions.includes(post.length)) 
          ? post.length 
          : getRandomLength(), // Randomly select from available options if not provided or invalid (or if Mix is selected)
        targetAudience: Array.isArray(post.targetAudience) && post.targetAudience.length > 0
          ? post.targetAudience
          : [campaign.settings?.targetAudience || 'General audience'],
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
          // Fallback: distribute purposes evenly across posts
          // Cycle through purposesToDistribute to ensure all purposes are represented
          return [purposesToDistribute[idx % purposesToDistribute.length]]
        })(),
        toneOfVoice: Array.isArray(post.toneOfVoice) && post.toneOfVoice.length > 0
          ? post.toneOfVoice
          : [defaultTones[idx % defaultTones.length]],
        goal: (() => {
          // Use goal if provided by AI, otherwise map from primaryPurpose or campaign settings
          if (typeof post.goal === 'string' && post.goal.trim() !== '') {
            const goalValue = post.goal.trim()
            // Validate it's a valid goal option
            if (GOAL_OPTIONS.includes(goalValue)) {
              return goalValue
            }
            // If not valid, try to map it
            return mapToGoalOption(goalValue)
          }
          // Map from primaryPurpose if available
          const purposeValue = Array.isArray(post.primaryPurpose) && post.primaryPurpose.length > 0
            ? post.primaryPurpose[0]
            : typeof post.primaryPurpose === 'string'
            ? post.primaryPurpose
            : purposesToDistribute[idx % purposesToDistribute.length]
          return mapToGoalOption(purposeValue)
        })(),
        voice: (() => {
          // Use voice if provided by AI, otherwise map from toneOfVoice or campaign settings
          if (typeof post.voice === 'string' && post.voice.trim() !== '') {
            const voiceValue = post.voice.trim()
            // Validate it's a valid voice option
            if (VOICE_OPTIONS.includes(voiceValue)) {
              return voiceValue
            }
            // If not valid, try to map it
            return mapToVoiceOption(voiceValue)
          }
          // Map from toneOfVoice if available
          const toneValue = Array.isArray(post.toneOfVoice) && post.toneOfVoice.length > 0
            ? post.toneOfVoice[0]
            : typeof post.toneOfVoice === 'string'
            ? post.toneOfVoice
            : defaultTones[idx % defaultTones.length]
          return mapToVoiceOption(toneValue)
        })(),
        includeHashtags: typeof post.includeHashtags === 'boolean' 
          ? post.includeHashtags
          : campaign.settings?.includeHashtags === 'never' 
            ? false 
            : campaign.settings?.includeHashtags === 'always'
              ? true
              : undefined,
        postFocus: typeof post.postFocus === 'string' && post.postFocus.trim() !== ''
          ? post.postFocus.trim()
          : undefined,
        topics: Array.isArray(post.topics) && post.topics.length > 0
          ? post.topics.filter((t): t is string => typeof t === 'string' && t.trim() !== '')
          : undefined,
      }
    });

    planJson.estimatedPosts = planJson.posts.length;
    planJson.description = planJson.description || campaign.description || 'Campaign focusing on engaging the target audience.';

    // Save plan to Firestore
    await adminDb.collection('campaign_plans').doc(campaignId).set({
      campaignId,
      workspaceId,
      userId,
      plan: planJson,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    return NextResponse.json({
      success: true,
      plan: planJson,
    });
  } catch (error) {
    console.error('Error generating campaign plan:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to generate campaign plan' },
      { status: 500 }
    );
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const campaignId = params.campaignId;

    const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
    
    if (!planDoc.exists) {
      return NextResponse.json(
        { error: 'Campaign plan not found' },
        { status: 404 }
      );
    }

    const planData = planDoc.data();
    
    // Check if plan has been approved
    if (planData?.planApprovedAt) {
      return NextResponse.json(
        { 
          error: 'Plan has already been approved',
          planApprovedAt: planData.planApprovedAt.toDate ? planData.planApprovedAt.toDate().toISOString() : planData.planApprovedAt,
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

