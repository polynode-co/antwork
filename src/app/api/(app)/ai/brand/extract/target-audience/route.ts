/**
 * Target Audience Extraction API Route
 * 
 * Extracts target audience data (demographics, psychographics, behavior, etc.) from websites using Firecrawl.
 * This endpoint is kept separate for future use - not called during workspace creation/onboarding.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { 
  getFirecrawl, 
  getOrCreateExtraction, 
  withTimeout, 
  normalizeUrl,
  handleExtractionError
} from '../shared';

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
  // Primary description
  targetAudience: z.string().optional().describe('A clear, concise description of who the target audience is - who the brand is speaking to (e.g., "Small business owners", "Young professionals", "Parents of young children", "B2B marketing managers")'),
  
  // Demographics
  ageRange: z.array(z.enum(AGE_RANGE_OPTIONS)).optional().describe('Age ranges - must be from: All ages, 18-24, 25-34, 35-44, 45-54, 55-64, 65+'),
  gender: z.enum(GENDER_OPTIONS).optional().describe('Gender - must be one of: male, female, both'),
  location: z.array(z.string()).optional().describe('Locations - extract any locations mentioned, can be custom (e.g., Global, Urban, Suburban, North America, Europe, specific cities or regions, etc.)'),
  incomeLevel: z.enum(INCOME_LEVEL_OPTIONS).optional().describe('Income level - must be one of: under-25k, 25k-50k, 50k-75k, 75k-100k, 100k-150k, 150k-200k, 200k-plus, varies'),
  businessType: z.enum(BUSINESS_TYPE_OPTIONS).optional().describe('Business type - must be one of: b2c, b2b, b2b2c, both, neither'),
  
  // Psychographics - allow custom values
  interests: z.array(z.string()).optional().describe('Interests - extract any interests mentioned, can be custom (e.g., Fitness & Exercise, Reading, Travel, Technology, specific hobbies, etc.)'),
  lifestyle: z.array(z.string()).optional().describe('Lifestyle characteristics of the target audience - can be custom or from options like: Career-driven, Family-focused, Eco-conscious, Tech-savvy, Health & Wellness, Creative, Entrepreneurial, Minimalist, Luxury-oriented, Budget-conscious, etc.'),
  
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

type TargetAudienceData = z.infer<typeof targetAudienceSchema>;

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
  
  // Map gender - exact match only (skip empty strings)
  if (data.gender && typeof data.gender === 'string' && data.gender.trim() !== '') {
    const matched = findExactOption(data.gender, GENDER_OPTIONS);
    if (matched) {
      mapped.gender = matched as typeof GENDER_OPTIONS[number];
    } else {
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
  
  // Map income level
  if (data.incomeLevel && typeof data.incomeLevel === 'string' && data.incomeLevel.trim() !== '') {
    const matched = findExactOption(data.incomeLevel, INCOME_LEVEL_OPTIONS);
    if (matched) {
      mapped.incomeLevel = matched as typeof INCOME_LEVEL_OPTIONS[number];
    } else {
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
  
  // Map business type
  if (data.businessType && typeof data.businessType === 'string' && data.businessType.trim() !== '') {
    const matched = findExactOption(data.businessType, BUSINESS_TYPE_OPTIONS);
    if (matched) {
      mapped.businessType = matched as typeof BUSINESS_TYPE_OPTIONS[number];
    } else {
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
    const filtered = data.ageRange
      .map((item: unknown) => typeof item === 'string' ? findExactOption(item, AGE_RANGE_OPTIONS) : null)
      .filter((item): item is typeof AGE_RANGE_OPTIONS[number] => item !== null);
    if (filtered.length > 0) {
      mapped.ageRange = filtered;
    }
  }
  
  // Location, interests, and lifestyle accept custom values
  if (Array.isArray(data.location)) {
    const filtered = data.location.filter((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0);
    if (filtered.length > 0) {
      mapped.location = filtered;
    }
  }
  if (Array.isArray(data.interests)) {
    const filtered = data.interests.filter((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0);
    if (filtered.length > 0) {
      mapped.interests = filtered;
    }
  }
  if (Array.isArray(data.lifestyle)) {
    const filtered = data.lifestyle.filter((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0);
    if (filtered.length > 0) {
      mapped.lifestyle = filtered;
    }
  }
  
  if (Array.isArray(data.buyingMotivations)) {
    const filtered = data.buyingMotivations
      .map((item: unknown) => typeof item === 'string' ? findExactOption(item, BUYING_MOTIVATION_OPTIONS) : null)
      .filter((item): item is typeof BUYING_MOTIVATION_OPTIONS[number] => item !== null);
    if (filtered.length > 0) {
      mapped.buyingMotivations = filtered;
    }
  }
  
  if (Array.isArray(data.decisionStyle)) {
    const filtered = data.decisionStyle
      .map((item: unknown) => typeof item === 'string' ? findExactOption(item, DECISION_STYLE_OPTIONS) : null)
      .filter((item): item is typeof DECISION_STYLE_OPTIONS[number] => item !== null);
    if (filtered.length > 0) {
      mapped.decisionStyle = filtered;
    }
  }
  
  if (Array.isArray(data.favoritePlatforms)) {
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
    const filtered = data.brandPerception
      .map((item: unknown) => typeof item === 'string' ? findExactOption(item, BRAND_PERCEPTION_OPTIONS) : null)
      .filter((item): item is typeof BRAND_PERCEPTION_OPTIONS[number] => item !== null);
    if (filtered.length > 0) {
      mapped.brandPerception = filtered;
    }
  }
  
  // Copy text fields as-is
  if (data.targetAudience && typeof data.targetAudience === 'string') mapped.targetAudience = data.targetAudience;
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
  
  if (typeof result === 'object' && result !== null) {
    const resultObj = result as Record<string, unknown>;
    
    if (resultObj.success === false || resultObj.status === 'failed') {
      const errorMessage = resultObj.error || resultObj.message || 'Unknown error';
      console.warn('[Brand Extraction] Firecrawl extract job failed:', errorMessage);
      return null;
    }
    
    if (Array.isArray(resultObj.data) && resultObj.data.length === 0 && resultObj.status === 'failed') {
      const errorMessage = resultObj.error || resultObj.message || 'Extract job failed';
      console.warn('[Brand Extraction] Firecrawl extract job failed with empty data:', errorMessage);
      return null;
    }
  }
  
  let extractedData: unknown = null;
  
  if (Array.isArray(result)) {
    if (result.length === 0) return null;
    
    const firstResult = result[0];
    if (firstResult) {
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
        extractedData = firstResult;
      }
    }
  } 
  else if (typeof result === 'object' && result !== null && 'data' in result) {
    const dataValue = (result as { data: unknown }).data;
    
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
  else if (typeof result === 'object' && result !== null) {
    extractedData = result;
  }

  if (extractedData) {
    if (typeof extractedData === 'string') {
      try {
        const jsonMatch = extractedData.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          extractedData = JSON.parse(jsonMatch[0]);
        }
      } catch {
        // Could not parse as JSON, return as is
      }
    }
    
    if (Array.isArray(extractedData) && extractedData.length === 0) {
      return null;
    }
  }
  
  return extractedData;
}

/**
 * Extract target audience data using Firecrawl extract API
 */
async function extractTargetAudienceFromWebsite(url: string): Promise<TargetAudienceData | null> {
  try {
    const normalizedUrl = normalizeUrl(url);
    
    console.log('[Brand Extraction] Extracting target audience data from website:', normalizedUrl);
    
    // Get Firecrawl client
    const firecrawl = getFirecrawl();
    
    // Simplified JSON schema for Firecrawl extract API
    const targetAudienceExtractSchema = {
      type: 'object' as const,
      properties: {
        targetAudience: { 
          type: 'string' as const,
          description: 'A clear description of who the target audience is (e.g., "Small business owners", "Young professionals", "B2B marketing managers")'
        },
        ageRange: {
          type: 'array' as const,
          items: {
            type: 'string' as const,
            enum: ['All ages', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'],
          },
        },
        gender: { type: 'string' as const, enum: ['male', 'female', 'both'] },
        location: { type: 'array' as const, items: { type: 'string' as const } },
        incomeLevel: {
          type: 'string' as const,
          enum: ['under-25k', '25k-50k', '50k-75k', '75k-100k', '100k-150k', '150k-200k', '200k-plus', 'varies'],
        },
        businessType: { type: 'string' as const, enum: ['b2c', 'b2b', 'b2b2c', 'both', 'neither'] },
        interests: { type: 'array' as const, items: { type: 'string' as const } },
        lifestyle: { 
          type: 'array' as const, 
          items: { type: 'string' as const },
          description: 'Lifestyle characteristics like Career-driven, Family-focused, Eco-conscious, Tech-savvy, Creative, Entrepreneurial, Minimalist, etc.'
        },
        painPoints: { type: 'string' as const },
        goals: { type: 'string' as const },
        influencers: { type: 'string' as const },
        buyingMotivations: {
          type: 'array' as const,
          items: {
            type: 'string' as const,
            enum: ['Price', 'Quality', 'Status', 'Convenience', 'Innovation', 'Sustainability', 'Brand reputation', 'Customer service', 'Customization', 'Speed'],
          },
        },
        decisionStyle: {
          type: 'array' as const,
          items: {
            type: 'string' as const,
            enum: ['Research-oriented', 'Emotional', 'Spontaneous', 'Analytical', 'Intuitive', 'Risk-averse', 'Early adopter', 'Follower', 'Independent'],
          },
        },
        favoritePlatforms: {
          type: 'array' as const,
          items: {
            type: 'string' as const,
            enum: ['Instagram', 'LinkedIn', 'TikTok', 'YouTube', 'Twitter/X', 'Facebook', 'Pinterest', 'Reddit', 'Threads'],
          },
        },
        brandPerception: {
          type: 'array' as const,
          items: {
            type: 'string' as const,
            enum: ['Innovative', 'Trustworthy', 'Premium', 'Accessible', 'Expert', 'Trendy', 'Reliable', 'Cutting-edge', 'Traditional', 'Modern', 'Eco-friendly', 'Luxury'],
          },
        },
      },
    };

    // Comprehensive prompt for target audience extraction
    const targetAudiencePrompt = `Extract detailed target audience information from the website:
    
1. WHO they are (targetAudience): A clear description of the primary target audience (e.g., "Small business owners", "Digital marketing professionals", "Young parents")
2. DEMOGRAPHICS: Age ranges, gender, geographic locations, income level, business type (B2B/B2C)
3. PSYCHOGRAPHICS: 
   - Interests: Their hobbies, passions, and areas of focus
   - Lifestyle: Their lifestyle characteristics such as Career-driven, Family-focused, Eco-conscious, Tech-savvy, Health & Wellness focused, Creative, Entrepreneurial, Minimalist, Luxury-oriented, Budget-conscious, etc.
4. MOTIVATIONS: Pain points, goals/aspirations, influencers they follow, buying motivations, decision-making style
5. DIGITAL BEHAVIOR: Favorite SOCIAL MEDIA platforms they use (Instagram, LinkedIn, TikTok, YouTube, Twitter/X, Facebook, Pinterest, Reddit, Threads - NOT web browsers), brand perception

Be specific and infer from the product/service offering who would most benefit from it.`;

    let targetAudienceResult: unknown = null;
    
    try {
      const extractResult = await withTimeout(
        firecrawl.extract({
          urls: [normalizedUrl],
          prompt: targetAudiencePrompt,
          schema: targetAudienceExtractSchema,
          maxAge: 172800000, // 2 days - leverage Firecrawl cache for faster, more reliable extractions
        }),
        90000, // 90 seconds overall timeout (slowest - complex schema)
        'Target audience extraction'
      );
      
      console.log('[Brand Extraction] Target audience extract raw response:', JSON.stringify(extractResult, null, 2).substring(0, 500));
      
      if (extractResult && typeof extractResult === 'object') {
        const result = extractResult as Record<string, unknown>;
        if (result.success === false || result.status === 'failed') {
          console.warn('[Brand Extraction] ✗ Target audience extract job failed:', result.error || result.message);
          return null;
        } else {
          targetAudienceResult = extractResult;
          console.log('[Brand Extraction] ✓ Target audience extraction completed');
        }
      } else {
        targetAudienceResult = extractResult;
        console.log('[Brand Extraction] ✓ Target audience extraction completed');
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.warn('[Brand Extraction] ✗ Target audience extraction failed or timed out:', errorMessage);
      return null;
    }

    // Process target audience data extraction result
    let targetAudienceData: TargetAudienceData | undefined;
    if (targetAudienceResult) {
      try {
        console.log('[Brand Extraction] Processing target audience data result');
        
        if (typeof targetAudienceResult === 'object' && targetAudienceResult !== null) {
          const resultObj = targetAudienceResult as Record<string, unknown>;
          if (resultObj.success === false || resultObj.status === 'failed') {
            const errorMessage = resultObj.error || resultObj.message || 'Unknown error';
            console.warn('[Brand Extraction] Target audience extraction failed:', errorMessage);
            return null;
          } else {
            const extractedAudienceData = extractDataFromResult(targetAudienceResult);
            
            if (extractedAudienceData) {
              console.log('[Brand Extraction] Extracted audience data before validation:', JSON.stringify(extractedAudienceData, null, 2));
              
              if (typeof extractedAudienceData === 'object' && extractedAudienceData !== null && !Array.isArray(extractedAudienceData)) {
                const cleanedData = { ...(extractedAudienceData as Record<string, unknown>) };
                
                // Remove empty strings from enum fields
                if (cleanedData.incomeLevel === '') delete cleanedData.incomeLevel;
                if (cleanedData.gender === '') delete cleanedData.gender;
                if (cleanedData.businessType === '') delete cleanedData.businessType;
                
                // Remove empty string fields
                if (typeof cleanedData.targetAudience === 'string' && cleanedData.targetAudience.trim() === '') {
                  delete cleanedData.targetAudience;
                }
                if (typeof cleanedData.painPoints === 'string' && cleanedData.painPoints.trim() === '') {
                  delete cleanedData.painPoints;
                }
                if (typeof cleanedData.goals === 'string' && cleanedData.goals.trim() === '') {
                  delete cleanedData.goals;
                }
                if (typeof cleanedData.influencers === 'string' && cleanedData.influencers.trim() === '') {
                  delete cleanedData.influencers;
                }
                
                // Clean empty arrays
                if (Array.isArray(cleanedData.ageRange) && cleanedData.ageRange.length === 0) {
                  delete cleanedData.ageRange;
                }
                if (Array.isArray(cleanedData.location) && cleanedData.location.length === 0) {
                  delete cleanedData.location;
                }
                if (Array.isArray(cleanedData.lifestyle) && cleanedData.lifestyle.length === 0) {
                  delete cleanedData.lifestyle;
                }
                if (Array.isArray(cleanedData.interests) && cleanedData.interests.length === 0) {
                  delete cleanedData.interests;
                }
                if (Array.isArray(cleanedData.buyingMotivations) && cleanedData.buyingMotivations.length === 0) {
                  delete cleanedData.buyingMotivations;
                }
                if (Array.isArray(cleanedData.decisionStyle) && cleanedData.decisionStyle.length === 0) {
                  delete cleanedData.decisionStyle;
                }
                if (Array.isArray(cleanedData.brandPerception) && cleanedData.brandPerception.length === 0) {
                  delete cleanedData.brandPerception;
                }
                
                // Fix and filter platform names before validation
                if (Array.isArray(cleanedData.favoritePlatforms)) {
                  cleanedData.favoritePlatforms = (cleanedData.favoritePlatforms as string[])
                    .map(platform => {
                      // Fix X -> Twitter/X
                      if (platform === 'X' || platform === 'x') return 'Twitter/X';
                      return platform;
                    })
                    .filter((platform): platform is string => {
                      // Remove invalid platforms (browsers, etc.) - only keep valid social media platforms
                      return typeof platform === 'string' && 
                        PLATFORM_OPTIONS.includes(platform as typeof PLATFORM_OPTIONS[number]);
                    });
                  
                  // Remove the field if no valid platforms remain
                  if (cleanedData.favoritePlatforms.length === 0) {
                    delete cleanedData.favoritePlatforms;
                  }
                }
                
                try {
                  const validatedData = targetAudienceSchema.parse(cleanedData);
                  targetAudienceData = validatedData;
                  console.log('[Brand Extraction] Successfully extracted target audience data:', JSON.stringify(targetAudienceData, null, 2));
                } catch (schemaError) {
                  console.warn('[Brand Extraction] Schema validation failed, attempting to map values:', schemaError);
                  const mappedData = mapTargetAudienceToValidOptions(cleanedData);
                  if (mappedData && Object.keys(mappedData).length > 0) {
                    try {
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
                      // Try to create a partial valid object
                      const safeMappedData: Partial<TargetAudienceData> = {};
                      if (mappedData.targetAudience && typeof mappedData.targetAudience === 'string') {
                        safeMappedData.targetAudience = mappedData.targetAudience;
                      }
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
                console.warn('[Brand Extraction] Extracted audience data is not a valid object');
              }
            } else {
              console.warn('[Brand Extraction] No target audience data extracted from result');
            }
          }
        } else {
          const extractedAudienceData = extractDataFromResult(targetAudienceResult);
          if (extractedAudienceData) {
            console.warn('[Brand Extraction] Unexpected result format, skipping target audience processing');
          }
        }
      } catch (audienceError) {
        console.warn('[Brand Extraction] Failed to process target audience data:', audienceError);
        return null;
      }
    } else {
      console.warn('[Brand Extraction] Target audience result is null or undefined');
    }

    return targetAudienceData || null;
  } catch (error) {
    console.error('Error extracting target audience data with Firecrawl:', error);
    throw error;
  }
}

export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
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

    console.log(`🔍 Extracting target audience data for website: ${website}, workspace: ${workspaceId}`);

    // Check if FIRECRAWL_API_KEY is available
    if (!process.env.FIRECRAWL_API_KEY) {
      return NextResponse.json(
        { error: 'Brand extraction service is not configured. Please contact support.' },
        { status: 500 }
      );
    }

    // Validate and normalize URL
    let normalizedWebsite: string;
    try {
      normalizedWebsite = normalizeUrl(website);
      new URL(normalizedWebsite);
    } catch (error) {
      console.error('[Brand Extraction] Invalid URL format:', website);
      return NextResponse.json(
        { error: 'Invalid website URL format. Please provide a valid URL (e.g., https://example.com).' },
        { status: 400 }
      );
    }

    // Extract target audience data using Firecrawl
    const extractionStartTime = Date.now();
    let extractedTargetAudience: TargetAudienceData | null;
    
    try {
      extractedTargetAudience = await getOrCreateExtraction(
        normalizedWebsite,
        () => withTimeout(
          extractTargetAudienceFromWebsite(normalizedWebsite),
          120000, // 2 minutes overall timeout
          'Target audience extraction'
        ),
        'target-audience' // Unique identifier for this extraction type
      );
      const extractionDuration = Date.now() - extractionStartTime;
      console.log(`[Brand Extraction] ✓ Target audience extraction completed in ${(extractionDuration / 1000).toFixed(2)}s`);
    } catch (error) {
      const extractionDuration = Date.now() - extractionStartTime;
      console.error(`[Brand Extraction] ✗ Target audience extraction failed after ${(extractionDuration / 1000).toFixed(2)}s:`, error);
      throw error;
    }
    
    if (!extractedTargetAudience) {
      console.warn('[Brand Extraction] No target audience data extracted from website');
      return NextResponse.json(
        { error: 'Unable to extract target audience data from the website.' },
        { status: 422 }
      );
    }

    console.log('✅ Target audience data extracted:', {
      hasTargetAudienceData: !!extractedTargetAudience,
      targetAudienceFields: extractedTargetAudience ? Object.keys(extractedTargetAudience).filter(k => extractedTargetAudience?.[k as keyof TargetAudienceData]) : [],
    });

    return NextResponse.json({
      success: true,
      data: {
        targetAudienceData: extractedTargetAudience,
      },
    });
  } catch (error) {
    console.error('Error extracting target audience data:', error);
    
    const errorResponse = handleExtractionError(error);
    return NextResponse.json(
      { 
        error: errorResponse.error,
        ...(errorResponse.details && { details: errorResponse.details }),
        suggestion: errorResponse.suggestion
      },
      { status: errorResponse.status }
    );
  }
}
