import { NextRequest, NextResponse } from 'next/server';
import Firecrawl from '@mendable/firecrawl-js';
import { z } from 'zod';
import { adminDb, admin, initializeAdmin } from '@/lib/firebase-admin';
import { getConfig } from '@/lib/config';
import { verifyAuthOrRespond } from '@/lib/api-auth';

// Lazy-initialize Firecrawl client to avoid build-time errors
let firecrawlInstance: Firecrawl | null = null;

function getFirecrawl(): Firecrawl {
  if (!firecrawlInstance) {
    const apiKey = process.env.FIRECRAWL_API_KEY;
    if (!apiKey) {
      throw new Error('FIRECRAWL_API_KEY environment variable is not set');
    }
    firecrawlInstance = new Firecrawl({ apiKey });
  }
  return firecrawlInstance;
}

interface BrandingColors {
  primary?: string;
  secondary?: string;
  accent?: string;
  background?: string;
  textPrimary?: string;
  textSecondary?: string;
}

interface BrandingFont {
  family: string;
}

interface BrandingTypography {
  fontFamilies?: {
    primary?: string;
    heading?: string;
    code?: string;
  };
}

interface BrandingInfo {
  logo?: string;
  colors?: BrandingColors;
  fonts?: BrandingFont[];
  typography?: BrandingTypography;
  personality?: string;
}

// Schema for structured brand data extraction
const brandDataSchema = z.object({
  brandName: z.string().optional().describe('The official name of the brand or company'),
  brandType: z.enum(['personal', 'business']).optional().describe('Whether this is a personal brand or business brand'),
  industry: z.string().optional().describe('The industry or sector the brand operates in (e.g., Technology, Healthcare, SaaS)'),
  tagline: z.string().optional().describe('The brand tagline or slogan'),
  mission: z.string().optional().describe('The brand mission statement or purpose'),
  values: z.array(z.string()).optional().describe('Core brand values - extract any values mentioned, can be custom (e.g., Innovation, Integrity, Customer-first, Sustainability, etc.)'),
  targetAudience: z.string().optional().describe('Description of the target audience or customer base'),
  toneOfVoice: z.string().optional().describe('The brand tone of voice - extract the actual tone used, can be custom (e.g., Professional, Casual, Friendly, Authoritative, Conversational, etc.)'),
  competitiveDifferentiators: z.string().optional().describe('What makes this brand unique or different from competitors'),
});

// Form option constants - must match exactly with frontend
const GENDER_OPTIONS = ['male', 'female', 'both'] as const;
const INCOME_LEVEL_OPTIONS = ['under-25k', '25k-50k', '50k-75k', '75k-100k', '100k-150k', '150k-200k', '200k-plus', 'varies'] as const;
const BUSINESS_TYPE_OPTIONS = ['b2c', 'b2b', 'b2b2c', 'both', 'neither'] as const;
const AGE_RANGE_OPTIONS = ['All ages', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'] as const;
const BUYING_MOTIVATION_OPTIONS = ['Price', 'Quality', 'Status', 'Convenience', 'Innovation', 'Sustainability', 'Brand reputation', 'Customer service', 'Customization', 'Speed'] as const;
const DECISION_STYLE_OPTIONS = ['Research-oriented', 'Emotional', 'Spontaneous', 'Analytical', 'Intuitive', 'Risk-averse', 'Early adopter', 'Follower', 'Independent'] as const;
const PLATFORM_OPTIONS = ['Instagram', 'LinkedIn', 'TikTok', 'YouTube', 'Twitter/X', 'Facebook', 'Pinterest', 'Reddit', 'Threads'] as const;
const BRAND_PERCEPTION_OPTIONS = ['Innovative', 'Trustworthy', 'Premium', 'Accessible', 'Expert', 'Trendy', 'Reliable', 'Cutting-edge', 'Traditional', 'Modern', 'Eco-friendly', 'Luxury'] as const;

// Schema for target audience data extraction
const targetAudienceSchema = z.object({
  // Demographics
  ageRange: z.array(z.enum(AGE_RANGE_OPTIONS)).optional().describe('Age ranges - must be from: All ages, 18-24, 25-34, 35-44, 45-54, 55-64, 65+'),
  gender: z.enum(GENDER_OPTIONS).optional().describe('Gender - must be one of: male, female, both'),
  location: z.array(z.string()).optional().describe('Locations - extract any locations mentioned, can be custom (e.g., Global, Urban, Suburban, North America, Europe, specific cities or regions, etc.)'),
  incomeLevel: z.enum(INCOME_LEVEL_OPTIONS).optional().describe('Income level - must be one of: under-25k, 25k-50k, 50k-75k, 75k-100k, 100k-150k, 150k-200k, 200k-plus, varies'),
  businessType: z.enum(BUSINESS_TYPE_OPTIONS).optional().describe('Business type - must be one of: b2c, b2b, b2b2c, both, neither'),
  
  // Psychographics - allow custom values
  interests: z.array(z.string()).optional().describe('Interests - extract any interests mentioned, can be custom (e.g., Fitness & Exercise, Reading, Travel, Technology, specific hobbies, etc.)'),
  lifestyle: z.array(z.string()).optional().describe('Lifestyle - extract any lifestyle characteristics mentioned, can be custom (e.g., Career-driven, Family-focused, Eco-conscious, Tech-savvy, specific lifestyle traits, etc.)'),
  
  // Pain Points & Goals
  painPoints: z.string().optional().describe('Main problems or challenges the target audience faces'),
  goals: z.string().optional().describe('Key desires, needs, or aspirations of the target audience'),
  influencers: z.string().optional().describe('Influencers or communities they follow (e.g., industry leaders, niche communities)'),
  
  // Behavior & Habits
  buyingMotivations: z.array(z.enum(BUYING_MOTIVATION_OPTIONS)).optional().describe('Buying motivations - must be from: Price, Quality, Status, Convenience, Innovation, Sustainability, Brand reputation, Customer service, Customization, Speed'),
  decisionStyle: z.array(z.enum(DECISION_STYLE_OPTIONS)).optional().describe('Decision style - must be from: Research-oriented, Emotional, Spontaneous, Analytical, Intuitive, Risk-averse, Early adopter, Follower, Independent'),
  
  // Digital Behavior
  favoritePlatforms: z.array(z.enum(PLATFORM_OPTIONS)).optional().describe('Platforms - must be from: Instagram, LinkedIn, TikTok, YouTube, Twitter/X, Facebook, Pinterest, Reddit, Threads'),
  
  // Brand Relationship
  brandPerception: z.array(z.enum(BRAND_PERCEPTION_OPTIONS)).optional().describe('Brand perception - must be from: Innovative, Trustworthy, Premium, Accessible, Expert, Trendy, Reliable, Cutting-edge, Traditional, Modern, Eco-friendly, Luxury'),
});

type BrandData = z.infer<typeof brandDataSchema>;
type TargetAudienceData = z.infer<typeof targetAudienceSchema>;

interface ExtractedBrandInfo {
  branding: BrandingInfo;
  brandData?: BrandData;
  targetAudienceData?: TargetAudienceData;
}

/**
 * Create a timeout promise that rejects after specified milliseconds
 */
function createTimeoutPromise(ms: number, operation: string): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(() => {
      reject(new Error(`${operation} timed out after ${ms}ms`));
    }, ms);
  });
}

/**
 * Wrap a promise with a timeout
 */
async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  operation: string
): Promise<T> {
  return Promise.race([
    promise,
    createTimeoutPromise(timeoutMs, operation),
  ]);
}

/**
 * Normalize website URL to ensure it has protocol
 */
function normalizeUrl(url: string): string {
  if (!url) return '';
  
  // If already has protocol, return as is
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  
  // Add https:// if missing
  return `https://${url}`;
}

/**
 * Helper function to find exact match in options array (case-insensitive)
 */
function findExactOption(value: string, options: readonly string[]): string | null {
  if (!value) return null;
  const valueLower = value.toLowerCase().trim();
  // First try exact match (case-sensitive)
  const exactMatch = options.find(opt => opt === value);
  if (exactMatch) return exactMatch;
  // Then try case-insensitive match
  const caseInsensitiveMatch = options.find(opt => opt.toLowerCase() === valueLower);
  if (caseInsensitiveMatch) return caseInsensitiveMatch;
  return null;
}

/**
 * Map extracted target audience values to valid form options (exact match with correct capitalization)
 */
function mapTargetAudienceToValidOptions(data: Record<string, unknown>): Partial<TargetAudienceData> {
  const mapped: Partial<TargetAudienceData> = {};
  
  // Map gender - exact match only
  if (data.gender && typeof data.gender === 'string') {
    const matched = findExactOption(data.gender, GENDER_OPTIONS);
    if (matched) {
      mapped.gender = matched as typeof GENDER_OPTIONS[number];
    } else {
      // Fallback: try to infer from keywords
      const genderLower = data.gender.toLowerCase();
      if (genderLower.includes('male') && !genderLower.includes('female')) {
        mapped.gender = 'male' as const;
      } else if (genderLower.includes('female') && !genderLower.includes('male')) {
        mapped.gender = 'female' as const;
      } else if (genderLower.includes('both') || genderLower.includes('all')) {
        mapped.gender = 'both' as const;
      }
    }
  }
  
  // Map income level - exact match first, then keyword matching
  if (data.incomeLevel && typeof data.incomeLevel === 'string') {
    const matched = findExactOption(data.incomeLevel, INCOME_LEVEL_OPTIONS);
    if (matched) {
      mapped.incomeLevel = matched as typeof INCOME_LEVEL_OPTIONS[number];
    } else {
      // Fallback: try to match based on keywords
      const incomeLower = data.incomeLevel.toLowerCase();
      if (incomeLower.includes('under') || (incomeLower.includes('25') && !incomeLower.includes('50'))) {
        mapped.incomeLevel = 'under-25k' as const;
      } else if (incomeLower.includes('25') && incomeLower.includes('50')) {
        mapped.incomeLevel = '25k-50k' as const;
      } else if (incomeLower.includes('50') && incomeLower.includes('75')) {
        mapped.incomeLevel = '50k-75k' as const;
      } else if (incomeLower.includes('75') && incomeLower.includes('100')) {
        mapped.incomeLevel = '75k-100k' as const;
      } else if (incomeLower.includes('100') && incomeLower.includes('150')) {
        mapped.incomeLevel = '100k-150k' as const;
      } else if (incomeLower.includes('150') && incomeLower.includes('200')) {
        mapped.incomeLevel = '150k-200k' as const;
      } else if (incomeLower.includes('200') || incomeLower.includes('plus') || incomeLower.includes('high')) {
        mapped.incomeLevel = '200k-plus' as const;
      } else {
        mapped.incomeLevel = 'varies' as const;
      }
    }
  }
  
  // Map business type - exact match first
  if (data.businessType && typeof data.businessType === 'string') {
    const matched = findExactOption(data.businessType, BUSINESS_TYPE_OPTIONS);
    if (matched) {
      mapped.businessType = matched as typeof BUSINESS_TYPE_OPTIONS[number];
    } else {
      // Fallback: try to infer from keywords
      const businessLower = data.businessType.toLowerCase();
      if (businessLower.includes('b2c') && businessLower.includes('b2b')) {
        mapped.businessType = 'both' as const;
      } else if (businessLower.includes('b2b2c')) {
        mapped.businessType = 'b2b2c' as const;
      } else if (businessLower.includes('b2b')) {
        mapped.businessType = 'b2b' as const;
      } else if (businessLower.includes('b2c')) {
        mapped.businessType = 'b2c' as const;
      } else {
        mapped.businessType = 'neither' as const;
      }
    }
  }
  
  // Map arrays - use exact match with correct capitalization
  if (Array.isArray(data.ageRange)) {
    mapped.ageRange = data.ageRange
      .map((item: unknown) => typeof item === 'string' ? findExactOption(item, AGE_RANGE_OPTIONS) : null)
      .filter((item): item is typeof AGE_RANGE_OPTIONS[number] => item !== null);
  }
  // Location, interests, and lifestyle accept custom values - no mapping needed
  if (Array.isArray(data.location)) {
    mapped.location = data.location.filter((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0);
  }
  if (Array.isArray(data.interests)) {
    mapped.interests = data.interests.filter((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0);
  }
  if (Array.isArray(data.lifestyle)) {
    mapped.lifestyle = data.lifestyle.filter((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0);
  }
  if (Array.isArray(data.buyingMotivations)) {
    mapped.buyingMotivations = data.buyingMotivations
      .map((item: unknown) => typeof item === 'string' ? findExactOption(item, BUYING_MOTIVATION_OPTIONS) : null)
      .filter((item): item is typeof BUYING_MOTIVATION_OPTIONS[number] => item !== null);
  }
  if (Array.isArray(data.decisionStyle)) {
    mapped.decisionStyle = data.decisionStyle
      .map((item: unknown) => typeof item === 'string' ? findExactOption(item, DECISION_STYLE_OPTIONS) : null)
      .filter((item): item is typeof DECISION_STYLE_OPTIONS[number] => item !== null);
  }
  if (Array.isArray(data.favoritePlatforms)) {
    // Map platform names to valid options with exact capitalization
    const mappedPlatforms: (typeof PLATFORM_OPTIONS[number])[] = [];
    const platformSet = new Set(PLATFORM_OPTIONS);
    
    for (const item of data.favoritePlatforms) {
      if (typeof item !== 'string') continue;
      
      const trimmedItem = item.trim();
      
      // First try exact match (case-sensitive)
      if (platformSet.has(trimmedItem as typeof PLATFORM_OPTIONS[number])) {
        mappedPlatforms.push(trimmedItem as typeof PLATFORM_OPTIONS[number]);
        continue;
      }
      
      // Then try case-insensitive match
      const exactMatch = findExactOption(trimmedItem, PLATFORM_OPTIONS);
      if (exactMatch && platformSet.has(exactMatch as typeof PLATFORM_OPTIONS[number])) {
        mappedPlatforms.push(exactMatch as typeof PLATFORM_OPTIONS[number]);
        continue;
      }
      
      // Then try keyword matching for common variations
      const itemLower = trimmedItem.toLowerCase();
      let matchedPlatform: typeof PLATFORM_OPTIONS[number] | null = null;
      
      if (itemLower.includes('twitter') || itemLower.includes(' x') || itemLower === 'x') {
        matchedPlatform = 'Twitter/X';
      } else if (itemLower.includes('instagram')) {
        matchedPlatform = 'Instagram';
      } else if (itemLower.includes('linkedin')) {
        matchedPlatform = 'LinkedIn';
      } else if (itemLower.includes('tiktok')) {
        matchedPlatform = 'TikTok';
      } else if (itemLower.includes('youtube')) {
        matchedPlatform = 'YouTube';
      } else if (itemLower.includes('facebook')) {
        matchedPlatform = 'Facebook';
      } else if (itemLower.includes('pinterest')) {
        matchedPlatform = 'Pinterest';
      } else if (itemLower.includes('reddit')) {
        matchedPlatform = 'Reddit';
      } else if (itemLower.includes('threads')) {
        matchedPlatform = 'Threads';
      }
      
      if (matchedPlatform && platformSet.has(matchedPlatform)) {
        mappedPlatforms.push(matchedPlatform);
      }
    }
    if (mappedPlatforms.length > 0) {
      mapped.favoritePlatforms = mappedPlatforms;
    }
  }
  if (Array.isArray(data.brandPerception)) {
    mapped.brandPerception = data.brandPerception
      .map((item: unknown) => typeof item === 'string' ? findExactOption(item, BRAND_PERCEPTION_OPTIONS) : null)
      .filter((item): item is typeof BRAND_PERCEPTION_OPTIONS[number] => item !== null);
  }
  
  // Copy text fields as-is
  if (data.painPoints && typeof data.painPoints === 'string') mapped.painPoints = data.painPoints;
  if (data.goals && typeof data.goals === 'string') mapped.goals = data.goals;
  if (data.influencers && typeof data.influencers === 'string') mapped.influencers = data.influencers;
  
  return mapped;
}

/**
 * Helper function to extract data from Firecrawl extract response
 */
function extractDataFromResult(result: unknown): unknown {
  if (!result) return null;
  
  let extractedData: unknown = null;
  
  // Check if it's an array
  if (Array.isArray(result)) {
    // If it's an empty array, return null
    if (result.length === 0) return null;
    
    const firstResult = result[0];
    if (firstResult) {
      // Check for extract property first (Firecrawl extract returns { extract: ... })
      if (firstResult.extract) {
        const extractValue = firstResult.extract;
        if (typeof extractValue === 'string') {
          try {
            extractedData = JSON.parse(extractValue);
          } catch {
            extractedData = extractValue;
          }
        } else {
          extractedData = extractValue;
        }
      } else if (firstResult.data) {
        extractedData = firstResult.data;
      } else {
        // If no extract or data property, use the first result itself
        extractedData = firstResult;
      }
    }
  } 
  // Check if it's an object with data property (Firecrawl's standard response)
  else if (typeof result === 'object' && result !== null && 'data' in result) {
    const dataValue = (result as { data: unknown }).data;
    
    // If data is an array, extract from first element
    if (Array.isArray(dataValue)) {
      if (dataValue.length === 0) return null;
      
      const firstDataItem = dataValue[0];
      if (firstDataItem && typeof firstDataItem === 'object' && 'extract' in firstDataItem) {
        const extractValue = (firstDataItem as { extract: unknown }).extract;
        if (typeof extractValue === 'string') {
          try {
            extractedData = JSON.parse(extractValue);
          } catch {
            extractedData = extractValue;
          }
        } else {
          extractedData = extractValue;
        }
      } else {
        extractedData = firstDataItem;
      }
    } else {
      extractedData = dataValue;
    }
  }
  // Check if it's an object with extract property
  else if (typeof result === 'object' && result !== null && 'extract' in result) {
    const extractValue = (result as { extract: unknown }).extract;
    if (typeof extractValue === 'string') {
      try {
        extractedData = JSON.parse(extractValue);
      } catch {
        extractedData = extractValue;
      }
    } else {
      extractedData = extractValue;
    }
  }
  // Check if it's the data directly
  else if (typeof result === 'object' && result !== null) {
    extractedData = result;
  }

  if (extractedData) {
    // If it's still a string, try to extract JSON from it
    if (typeof extractedData === 'string') {
      try {
        // Try to find JSON object in the string
        const jsonMatch = extractedData.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          extractedData = JSON.parse(jsonMatch[0]);
        }
      } catch {
        // Could not parse as JSON, return as is
      }
    }
    
    // If it's an empty array, return null
    if (Array.isArray(extractedData) && extractedData.length === 0) {
      return null;
    }
  }
  
  return extractedData;
}

/**
 * Download logo from URL and save it to workspace media library
 */
async function saveLogoToMediaLibrary(
  logoUrl: string,
  workspaceId: string,
  userId: string
): Promise<string | null> {
  try {
    if (!logoUrl) return null;

    console.log('[Brand Extraction] Downloading logo from:', logoUrl);

    // Download the logo image
    const response = await fetch(logoUrl);
    if (!response.ok) {
      console.warn('[Brand Extraction] Failed to download logo:', response.statusText);
      return null;
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    
    // Get content type from response or infer from URL
    const contentType = response.headers.get('content-type') || 'image/png';
    const urlPath = new URL(logoUrl).pathname;
    const extension = urlPath.match(/\.(jpg|jpeg|png|gif|webp|svg)$/i)?.[1] || 'png';
    const fileName = `logo-${Date.now()}.${extension}`;
    const storagePath = `workspaces/${workspaceId}/media/${fileName}`;

    // Ensure Firebase Admin is initialized
    initializeAdmin();

    // Upload to Firebase Storage using Admin SDK
    const config = getConfig();
    const bucket = admin.storage().bucket(config.firebase.storageBucket);
    const file = bucket.file(storagePath);

    await file.save(buffer, {
      metadata: {
        contentType,
      },
    });

    // Use Firebase Storage download URL format
    // This works with storage security rules that allow authenticated reads
    // Format: https://firebasestorage.googleapis.com/v0/b/{bucket}/o/{path}?alt=media
    const encodedPath = encodeURIComponent(storagePath);
    const downloadUrl = `https://firebasestorage.googleapis.com/v0/b/${config.firebase.storageBucket}/o/${encodedPath}?alt=media`;

    console.log('[Brand Extraction] Logo uploaded to media library:', downloadUrl);

    // Determine file type
    let fileType: 'image' | 'video' | 'other' = 'image';
    if (contentType.startsWith('image/')) {
      fileType = 'image';
    } else if (contentType.startsWith('video/')) {
      fileType = 'video';
    }

    // Save metadata to Firestore
    await adminDb.collection('media').add({
      workspaceId,
      url: downloadUrl,
      name: fileName,
      type: fileType,
      size: buffer.length,
      uploadedAt: new Date(),
      uploadedBy: userId,
      usedInPosts: 0,
      tags: ['brand-extraction', 'logo'],
    });

    console.log('[Brand Extraction] Logo metadata saved to Firestore');

    return downloadUrl;
  } catch (error) {
    console.error('[Brand Extraction] Error saving logo to media library:', error);
    // Don't fail the entire extraction if logo save fails
    return null;
  }
}

/**
 * Extract brand information using Firecrawl with multiple formats and structured data
 */
async function extractBrandInfoFromWebsite(url: string): Promise<ExtractedBrandInfo> {
  try {
    const normalizedUrl = normalizeUrl(url);
    
    console.log('[Brand Extraction] Scraping website with Firecrawl:', normalizedUrl);
    
    // Get Firecrawl client (lazy initialization)
    const firecrawl = getFirecrawl();
    
    // Run branding scrape and extractions in parallel for better performance
    console.log('[Brand Extraction] Starting parallel extractions...');
    
    // Scrape with branding format for visual elements - this is the most reliable
    const brandingPromise = (async () => {
      try {
        console.log('[Brand Extraction] Starting branding scrape...');
        const result = await withTimeout(
          firecrawl.scrape(normalizedUrl, {
            formats: ['branding'],
            timeout: 120000, // 2 minutes timeout
          }),
          90000, // 90 seconds overall timeout (shorter than Firecrawl timeout to fail fast)
          'Branding scrape'
        );
        console.log('[Brand Extraction] Branding scrape completed');
        return result;
      } catch (error) {
        console.warn('[Brand Extraction] Branding scrape failed:', error);
        return { branding: {} } as { branding?: Record<string, unknown> };
      }
    })();

    // Extract structured brand data using extract method with detailed prompt
    // Note: Extract endpoint can be unreliable, so we use shorter timeout and graceful failure
    const extractPrompt = `Extract comprehensive brand information from this website and return it as a JSON object with the following structure:
{
  "brandName": "The official name of the brand or company",
  "brandType": "MUST be exactly 'personal' or 'business'",
  "industry": "The industry or sector - try to match: Technology, Healthcare, Finance, E-commerce, SaaS, Education, Real Estate, Fashion, Food & Beverage, Travel, Entertainment, Professional Services, Manufacturing, Marketing & Advertising, Non-profit, or Other",
  "tagline": "The brand tagline or slogan",
  "mission": "The brand mission statement or purpose",
  "values": ["array of core brand values - extract any values mentioned on the website, can be custom (e.g., Innovation, Integrity, Sustainability, Customer-first, Quality, etc.)"],
  "targetAudience": "Description of the target audience or customer base",
  "toneOfVoice": "The brand tone of voice - extract the actual tone used on the website, can be custom (e.g., Professional, Casual, Friendly, Authoritative, Conversational, etc.)",
  "competitiveDifferentiators": "What makes this brand unique or different from competitors"
}

IMPORTANT:
- For "values": Extract any core values mentioned, don't restrict to predefined options
- For "toneOfVoice": Extract the actual tone used, don't restrict to predefined options
- Only include fields that you can confidently extract
- Return valid JSON only`;

    const brandDataPromise = (async () => {
      try {
        console.log('[Brand Extraction] Starting brand data extraction...');
        const result = await withTimeout(
          firecrawl.extract({
            urls: [normalizedUrl],
            prompt: extractPrompt,
            timeout: 60000, // 1 minute timeout for extract (shorter since it's less reliable)
          }),
          75000, // 75 seconds overall timeout
          'Brand data extraction'
        );
        console.log('[Brand Extraction] Brand data extraction completed');
        return result;
      } catch (error) {
        console.warn('[Brand Extraction] Brand data extraction failed or timed out:', error);
        return null;
      }
    })();

    // Extract target audience data - also with shorter timeout
    const targetAudiencePrompt = `Analyze this website and extract detailed target audience information. Return it as a JSON object with the following structure:

{
  "ageRange": ["array of age ranges - MUST be from: 'All ages', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'. Try to infer from content, imagery, language style, product/service type, and target market descriptions. If the website targets professionals/businesses, consider '25-34', '35-44', '45-54'. If it targets students, consider '18-24'. If it's a general consumer product, consider 'All ages' or multiple ranges. Include at least one age range if possible."],
  "gender": "MUST be one of: 'male', 'female', 'both' - or omit if not applicable",
  "location": ["array of locations - extract any locations mentioned, can be custom (e.g., Global, Urban, Suburban, North America, Europe, specific cities or regions, etc.)"],
  "incomeLevel": "MUST be one of: 'under-25k', '25k-50k', '50k-75k', '75k-100k', '100k-150k', '150k-200k', '200k-plus', 'varies' - or omit if not applicable",
  "businessType": "MUST be one of: 'b2c', 'b2b', 'b2b2c', 'both', 'neither' - or omit if not applicable",
  "interests": ["array - extract any interests mentioned, can be custom (e.g., Fitness & Exercise, Reading, Travel, Technology, specific hobbies, etc.)"],
  "lifestyle": ["array - extract any lifestyle characteristics mentioned, can be custom (e.g., Career-driven, Family-focused, Eco-conscious, Tech-savvy, specific lifestyle traits, etc.)"],
  "painPoints": "Main problems or challenges the target audience faces (free text)",
  "goals": "Key desires, needs, or aspirations of the target audience (free text)",
  "influencers": "Influencers or communities they follow (free text)",
  "buyingMotivations": ["array - MUST be from: 'Price', 'Quality', 'Status', 'Convenience', 'Innovation', 'Sustainability', 'Brand reputation', 'Customer service', 'Customization', 'Speed'"],
  "decisionStyle": ["array - MUST be from: 'Research-oriented', 'Emotional', 'Spontaneous', 'Analytical', 'Intuitive', 'Risk-averse', 'Early adopter', 'Follower', 'Independent'"],
  "favoritePlatforms": ["array - MUST be from: 'Instagram', 'LinkedIn', 'TikTok', 'YouTube', 'Twitter/X', 'Facebook', 'Pinterest', 'Reddit', 'Threads'"],
  "brandPerception": ["array - MUST be from: 'Innovative', 'Trustworthy', 'Premium', 'Accessible', 'Expert', 'Trendy', 'Reliable', 'Cutting-edge', 'Traditional', 'Modern', 'Eco-friendly', 'Luxury'"]
}

IMPORTANT: 
- For dropdown/select fields (gender, incomeLevel, businessType, ageRange, buyingMotivations, decisionStyle, favoritePlatforms, brandPerception), use EXACT values from the lists above
- For "ageRange": Try to infer from the website content, imagery, product type, and target market. If unsure, use 'All ages' or make reasonable inferences based on the product/service type and language used
- For "location", "interests", and "lifestyle": Extract any values mentioned, don't restrict to predefined options - these fields accept custom values
- Only include fields that you can confidently infer from the website content
- Return valid JSON only`;

    const targetAudiencePromise = (async () => {
      try {
        console.log('[Brand Extraction] Starting target audience extraction...');
        const result = await withTimeout(
          firecrawl.extract({
            urls: [normalizedUrl],
            prompt: targetAudiencePrompt,
            timeout: 60000, // 1 minute timeout for extract (shorter since it's less reliable)
          }),
          75000, // 75 seconds overall timeout
          'Target audience extraction'
        );
        console.log('[Brand Extraction] Target audience extraction completed');
        return result;
      } catch (error) {
        console.warn('[Brand Extraction] Target audience extraction failed or timed out:', error);
        // Don't fail the entire extraction if target audience times out
        return null;
      }
    })();

    // Wait for all parallel requests with overall timeout
    // Prioritize branding scrape (most reliable), extract calls are optional
    console.log('[Brand Extraction] Waiting for parallel extractions (branding scrape + 2 extract calls)...');
    const [scrapeResult, brandDataResult, targetAudienceResult] = await Promise.all([
      brandingPromise,
      brandDataPromise,
      targetAudiencePromise,
    ]);

    console.log('[Brand Extraction] All parallel extractions completed');

    // Extract branding information from Firecrawl response
    // Log the full branding structure to understand what fields are available
    console.log('[Brand Extraction] Full branding scrape result structure:', {
      hasBranding: !!scrapeResult.branding,
      brandingKeys: scrapeResult.branding ? Object.keys(scrapeResult.branding) : [],
      personalityType: scrapeResult.branding?.personality ? typeof scrapeResult.branding.personality : 'none',
      personalityPreview: scrapeResult.branding?.personality 
        ? (typeof scrapeResult.branding.personality === 'string' 
          ? scrapeResult.branding.personality.substring(0, 200) 
          : JSON.stringify(scrapeResult.branding.personality).substring(0, 200))
        : 'none'
    });
    
    const branding = (scrapeResult.branding || {}) as {
      logo?: string;
      images?: { logo?: string };
      colors?: {
        primary?: string;
        secondary?: string;
        accent?: string;
        background?: string;
        textPrimary?: string;
        textSecondary?: string;
      };
      fonts?: Array<string | { family?: string }>;
      typography?: {
        fontFamilies?: {
          primary?: string;
          heading?: string;
          code?: string;
        };
      };
      personality?: string | Record<string, unknown>; // JSON string or object from branding scrape format
    };
    
    // Extract only the fields we need: logo, colors, fonts, typography
    const extractedBranding: BrandingInfo = {
      logo: branding.logo || branding.images?.logo || undefined,
      colors: branding.colors ? {
        primary: branding.colors.primary,
        secondary: branding.colors.secondary,
        accent: branding.colors.accent,
        background: branding.colors.background,
        textPrimary: branding.colors.textPrimary,
        textSecondary: branding.colors.textSecondary,
      } : undefined,
      fonts: branding.fonts ? branding.fonts.map((font: string | { family?: string }) => ({
        family: typeof font === 'string' ? font : (font.family || '')
      })) : undefined,
      typography: branding.typography?.fontFamilies ? {
        fontFamilies: {
          primary: branding.typography.fontFamilies.primary,
          heading: branding.typography.fontFamilies.heading,
          code: branding.typography.fontFamilies.code,
        }
      } : undefined,
    };

    // Parse personality from branding scrape format (if available)
    // The personality field from branding scrape is a JSON string with: tone, energy, targetAudience
    let parsedPersonality: {
      tone?: string;
      energy?: string;
      targetAudience?: string;
    } | null = null;

    if (branding.personality) {
      try {
        // Log raw personality data before parsing
        console.log('[Brand Extraction] Raw personality from branding scrape:', {
          type: typeof branding.personality,
          value: typeof branding.personality === 'string' 
            ? branding.personality.substring(0, 500) + (branding.personality.length > 500 ? '...' : '')
            : JSON.stringify(branding.personality).substring(0, 500),
          fullLength: typeof branding.personality === 'string' 
            ? branding.personality.length 
            : JSON.stringify(branding.personality).length
        });
        
        // Try to parse as JSON string
        if (typeof branding.personality === 'string') {
          parsedPersonality = JSON.parse(branding.personality) as typeof parsedPersonality;
        } else if (typeof branding.personality === 'object' && branding.personality !== null) {
          parsedPersonality = branding.personality as unknown as typeof parsedPersonality;
        }
        
        console.log('[Brand Extraction] Successfully parsed personality from branding scrape:', JSON.stringify(parsedPersonality, null, 2));
        console.log('[Brand Extraction] Personality fields available:', parsedPersonality ? Object.keys(parsedPersonality) : []);
      } catch (parseError) {
        console.warn('[Brand Extraction] Failed to parse personality from branding scrape:', parseError);
        console.warn('[Brand Extraction] Raw personality value that failed to parse:', branding.personality);
      }
    } else {
      console.log('[Brand Extraction] No personality field found in branding scrape result');
    }

    // Process brand data extraction result
    let brandData: BrandData | undefined;
    if (brandDataResult) {
      try {
        console.log('[Brand Extraction] Processing brand data result');
        const extractedData = extractDataFromResult(brandDataResult);
        
        if (extractedData) {
          console.log('[Brand Extraction] Extracted brand data before validation:', JSON.stringify(extractedData, null, 2));
          
          // Validate and parse the data
          if (typeof extractedData === 'object' && extractedData !== null) {
            const validatedData = brandDataSchema.parse(extractedData);
            brandData = validatedData;
            console.log('[Brand Extraction] Successfully extracted structured brand data:', JSON.stringify(brandData, null, 2));
          }
        }
      } catch (extractError) {
        console.warn('[Brand Extraction] Failed to process brand data, continuing without it:', extractError);
      }
    }

    // Process target audience data extraction result
    let targetAudienceData: TargetAudienceData | undefined;
    if (targetAudienceResult) {
      try {
        console.log('[Brand Extraction] Processing target audience data result');
        console.log('[Brand Extraction] Raw target audience result:', JSON.stringify(targetAudienceResult, null, 2));
        const extractedAudienceData = extractDataFromResult(targetAudienceResult);
        
        if (extractedAudienceData) {
          console.log('[Brand Extraction] Extracted audience data before validation:', JSON.stringify(extractedAudienceData, null, 2));
          
          // Validate and parse the data
          if (typeof extractedAudienceData === 'object' && extractedAudienceData !== null && !Array.isArray(extractedAudienceData)) {
            // Try to parse with schema - this will validate enum values
            try {
              const validatedData = targetAudienceSchema.parse(extractedAudienceData);
              targetAudienceData = validatedData;
              console.log('[Brand Extraction] Successfully extracted target audience data:', JSON.stringify(targetAudienceData, null, 2));
            } catch (schemaError) {
              // If schema validation fails, try to map values to valid options
              console.warn('[Brand Extraction] Schema validation failed, attempting to map values:', schemaError);
              const mappedData = mapTargetAudienceToValidOptions(extractedAudienceData as Record<string, unknown>);
              if (mappedData && Object.keys(mappedData).length > 0) {
                try {
                  // Ensure favoritePlatforms only contains valid enum values
                  if (mappedData.favoritePlatforms && Array.isArray(mappedData.favoritePlatforms)) {
                    mappedData.favoritePlatforms = mappedData.favoritePlatforms.filter((platform): platform is typeof PLATFORM_OPTIONS[number] => 
                      PLATFORM_OPTIONS.includes(platform as typeof PLATFORM_OPTIONS[number])
                    );
                  }
                  
                  const validatedData = targetAudienceSchema.parse(mappedData);
                  targetAudienceData = validatedData;
                  console.log('[Brand Extraction] Successfully mapped and validated target audience data');
                } catch (validationError) {
                  console.warn('[Brand Extraction] Failed to validate mapped data:', validationError);
                  // Try to create a partial valid object by removing problematic fields
                  const safeMappedData: Partial<TargetAudienceData> = {};
                  if (mappedData.ageRange && Array.isArray(mappedData.ageRange)) {
                    safeMappedData.ageRange = mappedData.ageRange.filter((age): age is typeof AGE_RANGE_OPTIONS[number] => 
                      AGE_RANGE_OPTIONS.includes(age as typeof AGE_RANGE_OPTIONS[number])
                    );
                  }
                  if (mappedData.gender && GENDER_OPTIONS.includes(mappedData.gender as typeof GENDER_OPTIONS[number])) {
                    safeMappedData.gender = mappedData.gender as typeof GENDER_OPTIONS[number];
                  }
                  if (mappedData.location && Array.isArray(mappedData.location)) {
                    safeMappedData.location = mappedData.location.filter((loc): loc is string => typeof loc === 'string');
                  }
                  if (mappedData.interests && Array.isArray(mappedData.interests)) {
                    safeMappedData.interests = mappedData.interests.filter((int): int is string => typeof int === 'string');
                  }
                  if (mappedData.lifestyle && Array.isArray(mappedData.lifestyle)) {
                    safeMappedData.lifestyle = mappedData.lifestyle.filter((life): life is string => typeof life === 'string');
                  }
                  if (mappedData.painPoints && typeof mappedData.painPoints === 'string') {
                    safeMappedData.painPoints = mappedData.painPoints;
                  }
                  if (mappedData.goals && typeof mappedData.goals === 'string') {
                    safeMappedData.goals = mappedData.goals;
                  }
                  if (mappedData.influencers && typeof mappedData.influencers === 'string') {
                    safeMappedData.influencers = mappedData.influencers;
                  }
                  if (mappedData.favoritePlatforms && Array.isArray(mappedData.favoritePlatforms)) {
                    safeMappedData.favoritePlatforms = mappedData.favoritePlatforms.filter((platform): platform is typeof PLATFORM_OPTIONS[number] => 
                      PLATFORM_OPTIONS.includes(platform as typeof PLATFORM_OPTIONS[number])
                    );
                  }
                  if (Object.keys(safeMappedData).length > 0) {
                    targetAudienceData = safeMappedData as TargetAudienceData;
                    console.log('[Brand Extraction] Created partial valid target audience data');
                  } else {
                    console.warn('[Brand Extraction] No valid target audience data could be extracted');
                  }
                }
              } else {
                console.warn('[Brand Extraction] No mappable target audience data found');
              }
            }
          } else {
            console.warn('[Brand Extraction] Extracted audience data is not a valid object:', typeof extractedAudienceData, Array.isArray(extractedAudienceData));
          }
        } else {
          console.warn('[Brand Extraction] No target audience data extracted from result');
        }
      } catch (audienceError) {
        console.warn('[Brand Extraction] Failed to process target audience data, continuing without it:', audienceError);
      }
    } else {
      console.warn('[Brand Extraction] Target audience result is null or undefined');
    }

    // Extract personality fields and add to brandData and targetAudienceData
    // Note: Branding scrape personality provides short values (e.g., "modern", "medium")
    // We prioritize more detailed values from brandData extraction when available
    if (parsedPersonality || brandData) {
      // Add personality fields to brandData (create if doesn't exist)
      if (!brandData) {
        brandData = {};
      }
      
      const personality = parsedPersonality as {
        tone?: string;
        energy?: string;
        summary?: string;
        targetAudience?: string;
      } | null;
      
      // Tone: Expand short tone values to be more descriptive
      if (brandData.toneOfVoice && brandData.toneOfVoice.trim().length > 0) {
        const toneValue = brandData.toneOfVoice.trim();
        // If tone is short (single word or less than 20 chars), expand it
        if (toneValue.split(/\s+/).length === 1 && toneValue.length < 20) {
          // Create a more elaborated tone description
          (brandData as Record<string, unknown>).tone = `${toneValue} and clear, with a focus on expertise and effective communication.`;
        } else {
          (brandData as Record<string, unknown>).tone = toneValue;
        }
      } else if (personality?.tone) {
        const toneValue = personality.tone.trim();
        // If tone is short, expand it
        if (toneValue.split(/\s+/).length === 1 && toneValue.length < 20) {
          (brandData as Record<string, unknown>).tone = `${toneValue} and clear, with a focus on expertise and effective communication.`;
        } else {
          (brandData as Record<string, unknown>).tone = toneValue;
        }
      }
      
      // Energy: Use personality.energy even if short (branding scrape format doesn't provide this in brandData)
      if (personality?.energy) {
        const energyValue = personality.energy.trim();
        // If energy is short, expand it
        if (energyValue.split(/\s+/).length === 1 && energyValue.length < 20) {
          // Map common short energy values to more descriptive ones
          const energyMap: Record<string, string> = {
            'medium': 'Moderate and balanced, maintaining steady engagement without being overwhelming.',
            'high': 'Energetic and dynamic, reflecting enthusiasm and forward momentum.',
            'low': 'Calm and measured, focusing on thoughtful and deliberate communication.',
            'medium-high': 'Energetic and ambitious, reflecting a culture that thrives on rapid development and innovation.',
          };
          (brandData as Record<string, unknown>).energy = energyMap[energyValue.toLowerCase()] || `${energyValue.charAt(0).toUpperCase() + energyValue.slice(1)} and balanced, maintaining appropriate engagement levels.`;
        } else {
          (brandData as Record<string, unknown>).energy = energyValue;
        }
      }
      
      // Target Audience: Always use the more detailed value, and ensure it's added to targetAudienceData
      const personalityAudience = personality?.targetAudience?.trim() || '';
      const brandDataAudience = brandData?.targetAudience?.trim() || '';
      
      // Determine which target audience to use (prefer the more detailed one)
      let finalTargetAudience = '';
      if (brandDataAudience && brandDataAudience.length >= personalityAudience.length) {
        finalTargetAudience = brandDataAudience;
      } else if (personalityAudience) {
        finalTargetAudience = personalityAudience;
      }
      
      // Always add targetAudience to targetAudienceData if we have a value
      if (finalTargetAudience) {
        if (!targetAudienceData) {
          targetAudienceData = {};
        }
        (targetAudienceData as Record<string, unknown>).targetAudience = finalTargetAudience;
      }
    }

    console.log('[Brand Extraction] Successfully extracted brand info:', {
      hasLogo: !!extractedBranding.logo,
      hasColors: !!extractedBranding.colors,
      fontCount: extractedBranding.fonts?.length || 0,
      hasTypography: !!extractedBranding.typography,
      hasPersonality: !!parsedPersonality,
      personalityFields: parsedPersonality ? Object.keys(parsedPersonality) : [],
      hasBrandData: !!brandData,
      brandDataFields: brandData ? Object.keys(brandData).filter(k => brandData?.[k as keyof BrandData]) : [],
      hasTargetAudienceData: !!targetAudienceData,
      targetAudienceFields: targetAudienceData ? Object.keys(targetAudienceData).filter(k => targetAudienceData?.[k as keyof TargetAudienceData]) : [],
    });

    return {
      branding: extractedBranding,
      brandData: brandData,
      targetAudienceData: targetAudienceData,
    };
  } catch (error) {
    console.error('Error extracting brand info with Firecrawl:', error);
    throw error;
  }
}

export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response
    }

    const { userId } = authResult;
    const body = await request.json();
    const { website, workspaceId } = body;

    if (!website) {
      return NextResponse.json(
        { error: 'Website URL is required' },
        { status: 400 }
      );
    }

    if (!workspaceId) {
      return NextResponse.json(
        { error: 'Workspace ID is required' },
        { status: 400 }
      );
    }

    console.log(`🔍 Extracting brand info for website: ${website}, workspace: ${workspaceId}`);

    // Check if FIRECRAWL_API_KEY is available
    if (!process.env.FIRECRAWL_API_KEY) {
      return NextResponse.json(
        { error: 'Brand extraction service is not configured. Please contact support.' },
        { status: 500 }
      );
    }

    // Extract brand information using Firecrawl with overall timeout (2.5 minutes)
    // This ensures the request doesn't hang indefinitely
    const extractionStartTime = Date.now();
    let extractedInfo: ExtractedBrandInfo;
    
    try {
      extractedInfo = await withTimeout(
        extractBrandInfoFromWebsite(website),
        150000, // 2.5 minutes overall timeout
        'Brand extraction'
      );
      const extractionDuration = Date.now() - extractionStartTime;
      console.log(`[Brand Extraction] Extraction completed in ${extractionDuration}ms`);
    } catch (error) {
      const extractionDuration = Date.now() - extractionStartTime;
      console.error(`[Brand Extraction] Extraction failed after ${extractionDuration}ms:`, error);
      throw error;
    }

    // If logo was extracted, save it to media library
    if (extractedInfo.branding.logo) {
      console.log('[Brand Extraction] Saving extracted logo to media library...');
      const savedLogoUrl = await saveLogoToMediaLibrary(
        extractedInfo.branding.logo,
        workspaceId,
        userId
      );
      
      if (savedLogoUrl) {
        // Replace the original logo URL with the saved media library URL
        extractedInfo.branding.logo = savedLogoUrl;
        console.log('[Brand Extraction] Logo saved to media library and URL updated');
      } else {
        console.warn('[Brand Extraction] Failed to save logo to media library, keeping original URL');
      }
    }

    console.log('✅ Brand information extracted:', {
      hasLogo: !!extractedInfo.branding.logo,
      hasColors: !!extractedInfo.branding.colors,
      fontCount: extractedInfo.branding.fonts?.length || 0,
      hasBrandData: !!extractedInfo.brandData,
      brandDataFields: extractedInfo.brandData ? Object.keys(extractedInfo.brandData).filter(k => extractedInfo.brandData?.[k as keyof BrandData]) : [],
      hasTargetAudienceData: !!extractedInfo.targetAudienceData,
      targetAudienceFields: extractedInfo.targetAudienceData ? Object.keys(extractedInfo.targetAudienceData).filter(k => extractedInfo.targetAudienceData?.[k as keyof TargetAudienceData]) : [],
    });

    return NextResponse.json({
      success: true,
      data: extractedInfo,
    });
  } catch (error) {
    console.error('Error extracting brand information:', error);
    
    // Provide user-friendly error messages
    if (error instanceof Error) {
      // Check for timeout errors
      if (error.message.includes('timeout') || error.message.includes('ETIMEDOUT') || error.message.includes('exceeded')) {
        return NextResponse.json(
          { error: 'The website took too long to respond. Please try again or check if the website is accessible.' },
          { status: 408 }
        );
      }
      if (error.message.includes('fetch failed') || error.message.includes('ENOTFOUND')) {
        return NextResponse.json(
          { error: 'Failed to access website. Please check the URL and try again.' },
          { status: 400 }
        );
      }
      if (error.message.includes('API key') || error.message.includes('authentication')) {
        return NextResponse.json(
          { error: 'Brand extraction service configuration error. Please contact support.' },
          { status: 500 }
        );
      }
    }

    return NextResponse.json(
      { error: 'Failed to extract brand information. Please try again later.' },
      { status: 500 }
    );
  }
}









