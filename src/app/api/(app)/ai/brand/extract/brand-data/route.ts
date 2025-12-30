/**
 * Brand Data Extraction API Route
 * 
 * Extracts structured brand identity data (name, type, industry, tagline, mission, values, etc.) from websites using Firecrawl.
 * This endpoint focuses on Brand Identity tab fields only, excluding:
 * - Visual branding (logo, colors, fonts, typography) - handled by branding endpoint
 * - Target audience data - handled by target-audience endpoint
 * - Content guidelines (toneOfVoice) - handled separately
 * 
 * Called during workspace creation/onboarding alongside the branding endpoint to extract complete brand identity information.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { 
  getFirecrawl, 
  getOrCreateExtraction, 
  withTimeout, 
  normalizeUrl,
  handleExtractionError,
  isInsufficientCreditsError
} from '../shared';

// Schema for Brand Identity data extraction (excludes visual branding and other tab fields)
const brandDataSchema = z.object({
  brandName: z.string().optional().nullable().transform(val => val || undefined),
  brandType: z.enum(['personal', 'business']).optional().nullable().transform(val => val || undefined),
  industry: z.string().optional().nullable().transform(val => val || undefined),
  tagline: z.string().optional().nullable().transform(val => val || undefined),
  mission: z.string().optional().nullable().transform(val => val || undefined),
  values: z.array(z.string()).optional().nullable().transform(val => val || undefined),
  tone: z.string().optional().nullable().transform(val => val || undefined),
  energy: z.string().optional().nullable().transform(val => val || undefined),
  competitiveDifferentiators: z.string().optional().nullable().transform(val => val || undefined),
});

type BrandData = z.infer<typeof brandDataSchema>;

/**
 * Helper function to extract data from Firecrawl extract response
 */
function extractDataFromResult(result: unknown): unknown {
  if (!result) return null;
  
  // Check for failed Firecrawl responses first
  if (typeof result === 'object' && result !== null) {
    const resultObj = result as Record<string, unknown>;
    
    // Check for success: false or status: "failed"
    if (resultObj.success === false || resultObj.status === 'failed') {
      const errorMessage = resultObj.error || resultObj.message || 'Unknown error';
      console.warn('[Brand Extraction] Firecrawl extract job failed:', errorMessage);
      return null;
    }
    
    // Check if data is empty array (indicates failure)
    if (Array.isArray(resultObj.data) && resultObj.data.length === 0 && resultObj.status === 'failed') {
      const errorMessage = resultObj.error || resultObj.message || 'Extract job failed';
      console.warn('[Brand Extraction] Firecrawl extract job failed with empty data:', errorMessage);
      return null;
    }
  }
  
  let extractedData: unknown = null;
  
  // Check if it's an array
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
  // Check if it's an object with data property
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
 * Extract brand data using Firecrawl extract API
 */
async function extractBrandDataFromWebsite(url: string): Promise<BrandData | null> {
  try {
    const normalizedUrl = normalizeUrl(url);
    
    console.log('[Brand Extraction] Extracting brand data from website:', normalizedUrl);
    
    // Get Firecrawl client
    const firecrawl = getFirecrawl();
    
    // Simplified JSON schema for Firecrawl extract API - Brand Identity fields only
    const brandDataExtractSchema = {
      type: 'object' as const,
      properties: {
        brandName: { type: 'string' as const },
        brandType: { type: 'string' as const, enum: ['personal', 'business'] },
        industry: { type: 'string' as const },
        tagline: { type: 'string' as const },
        mission: { type: 'string' as const },
        values: { type: 'array' as const, items: { type: 'string' as const } },
        tone: { type: 'string' as const },
        energy: { type: 'string' as const },
        competitiveDifferentiators: { type: 'string' as const },
      },
    };

    // Prompt focused on Brand Identity fields only (excludes visual branding, target audience, content guidelines)
    const brandDataPrompt = `Extract the brand identity information from this website. Focus on:

1. brandName: The company or brand name
2. brandType: Either "personal" (individual/influencer) or "business" (company/organization)
3. industry: The industry or sector (e.g., "Technology", "Healthcare", "E-commerce")
4. tagline: The brand's tagline or slogan
5. mission: The mission statement or purpose
6. values: An array of core values (e.g., ["Innovation", "Integrity", "Sustainability", "Customer-first", "Quality"]). Look for explicitly stated values or infer from the brand's messaging. ALWAYS provide at least 2-5 values.
7. tone: The communication tone - provide a brief description (1-2 sentences) that captures the writing style. Analyze: Is it formal or casual? Serious or playful? Direct or narrative? Authoritative or conversational? Include descriptive words like: Professional, Friendly, Witty, Inspirational, Bold, Warm, Technical, etc.
8. energy: The brand energy level - provide a brief description (1-2 sentences) that captures the pace and intensity. Analyze: Is the messaging high-energy and exciting, calm and measured, urgent and action-oriented, or relaxed and contemplative? Include descriptive words like: Dynamic, Energetic, Calm, Professional, Enthusiastic, Measured, Vibrant, etc.
9. competitiveDifferentiators: What makes this brand unique or different from competitors

Important: 
- For "values", NEVER leave empty - always provide at least 2-5 values based on the brand's messaging. Common values: Innovation, Integrity, Quality, Sustainability, Transparency, Collaboration, Excellence, Diversity, Growth, Customer-first, Authenticity, Empowerment.
- For "tone", write 1-2 sentences describing the communication style with specific adjectives.
- For "energy", write 1-2 sentences describing the brand's energy level and pace with specific adjectives.
- Do NOT extract visual branding (logo, colors, fonts), target audience information, or detailed content guidelines.`;

    let brandDataResult: unknown = null;
    
    try {
      const extractResult = await withTimeout(
        firecrawl.extract({
          urls: [normalizedUrl],
          prompt: brandDataPrompt,
          schema: brandDataExtractSchema,
        }),
        75000, // 75 seconds overall timeout (medium - extract with schema)
        'Brand data extraction'
      );
      
      console.log('[Brand Extraction] Brand data extract raw response:', JSON.stringify(extractResult, null, 2).substring(0, 500));
      
      // Check if extract job actually succeeded
      if (extractResult && typeof extractResult === 'object') {
        const result = extractResult as Record<string, unknown>;
        if (result.success === false || result.status === 'failed') {
          console.warn('[Brand Extraction] ✗ Brand data extract job failed:', result.error || result.message);
          return null;
        } else {
          brandDataResult = extractResult;
          console.log('[Brand Extraction] ✓ Brand data extraction completed');
        }
      } else {
        brandDataResult = extractResult;
        console.log('[Brand Extraction] ✓ Brand data extraction completed');
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.warn('[Brand Extraction] ✗ Brand data extraction failed or timed out:', errorMessage);
      
      // Handle insufficient credits error gracefully - return null to allow partial extraction
      if (isInsufficientCreditsError(error)) {
        console.warn('[Brand Extraction] Insufficient credits - returning null for brand data');
        return null;
      }
      
      return null;
    }

    // Process brand data extraction result
    let brandData: BrandData | undefined;
    if (brandDataResult) {
      try {
        console.log('[Brand Extraction] Processing brand data result');
        
        if (typeof brandDataResult === 'object' && brandDataResult !== null) {
          const resultObj = brandDataResult as Record<string, unknown>;
          if (resultObj.success === false || resultObj.status === 'failed') {
            const errorMessage = resultObj.error || resultObj.message || 'Unknown error';
            console.warn('[Brand Extraction] Brand data extraction failed:', errorMessage);
            return null;
          } else {
            const extractedData = extractDataFromResult(brandDataResult);
            
            if (extractedData) {
              console.log('[Brand Extraction] Extracted brand data before validation:', JSON.stringify(extractedData, null, 2));
              
              if (typeof extractedData === 'object' && extractedData !== null) {
                try {
                  const validatedData = brandDataSchema.parse(extractedData);
                  brandData = validatedData;
                  console.log('[Brand Extraction] Successfully extracted structured brand data:', JSON.stringify(brandData, null, 2));
                } catch (parseError) {
                  console.warn('[Brand Extraction] Schema validation failed, attempting to clean and retry:', parseError);
                  // Clean null/empty values and retry
                  const cleanedData = Object.fromEntries(
                    Object.entries(extractedData).map(([key, value]) => [
                      key,
                      value === null || value === '' ? undefined : value
                    ])
                  );
                  try {
                    const validatedData = brandDataSchema.parse(cleanedData);
                    brandData = validatedData;
                    console.log('[Brand Extraction] Successfully extracted brand data after cleaning:', JSON.stringify(brandData, null, 2));
                  } catch (retryError) {
                    console.warn('[Brand Extraction] Failed to validate brand data even after cleaning:', retryError);
                    // Return partial data if validation fails - better than nothing
                    brandData = cleanedData as BrandData;
                    console.log('[Brand Extraction] Returning partial brand data:', JSON.stringify(brandData, null, 2));
                  }
                }
              }
            }
          }
        } else {
          const extractedData = extractDataFromResult(brandDataResult);
          if (extractedData && typeof extractedData === 'object' && extractedData !== null) {
            try {
              const validatedData = brandDataSchema.parse(extractedData);
              brandData = validatedData;
              console.log('[Brand Extraction] Successfully extracted structured brand data:', JSON.stringify(brandData, null, 2));
            } catch (parseError) {
              console.warn('[Brand Extraction] Schema validation failed, attempting to clean and retry:', parseError);
              // Clean null/empty values and retry
              const cleanedData = Object.fromEntries(
                Object.entries(extractedData).map(([key, value]) => [
                  key,
                  value === null || value === '' ? undefined : value
                ])
              );
              try {
                const validatedData = brandDataSchema.parse(cleanedData);
                brandData = validatedData;
                console.log('[Brand Extraction] Successfully extracted brand data after cleaning:', JSON.stringify(brandData, null, 2));
              } catch (retryError) {
                console.warn('[Brand Extraction] Failed to validate brand data even after cleaning:', retryError);
                // Return partial data if validation fails - better than nothing
                brandData = cleanedData as BrandData;
                console.log('[Brand Extraction] Returning partial brand data:', JSON.stringify(brandData, null, 2));
              }
            }
          }
        }
      } catch (extractError) {
        const errorMessage = extractError instanceof Error ? extractError.message : String(extractError);
        console.error('[Brand Extraction] Failed to process brand data:', errorMessage, extractError);
        // Don't return null immediately - try to extract partial data if possible
        throw extractError;
      }
    }

    return brandData || null;
  } catch (error) {
    console.error('Error extracting brand data with Firecrawl:', error);
    
    // Handle insufficient credits error gracefully - return null to allow partial extraction
    if (isInsufficientCreditsError(error)) {
      console.warn('[Brand Extraction] Insufficient credits - returning null for brand data');
      return null;
    }
    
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

    console.log(`🔍 Extracting brand data for website: ${website}, workspace: ${workspaceId}`);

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
    } catch {
      console.error('[Brand Extraction] Invalid URL format:', website);
      return NextResponse.json(
        { error: 'Invalid website URL format. Please provide a valid URL (e.g., https://example.com).' },
        { status: 400 }
      );
    }

    // Extract brand data using Firecrawl
    const extractionStartTime = Date.now();
    let extractedBrandData: BrandData | null;
    
    try {
      extractedBrandData = await getOrCreateExtraction(
        normalizedWebsite,
        () => withTimeout(
          extractBrandDataFromWebsite(normalizedWebsite),
          120000, // 2 minutes overall timeout
          'Brand data extraction'
        ),
        'brand-data' // Unique identifier for this extraction type
      );
      const extractionDuration = Date.now() - extractionStartTime;
      console.log(`[Brand Extraction] ✓ Brand data extraction completed in ${(extractionDuration / 1000).toFixed(2)}s`);
    } catch (error) {
      const extractionDuration = Date.now() - extractionStartTime;
      console.error(`[Brand Extraction] ✗ Brand data extraction failed after ${(extractionDuration / 1000).toFixed(2)}s:`, error);
      throw error;
    }
    
    // Check if we have any meaningful data (at least one non-empty field)
    const hasData = extractedBrandData && Object.values(extractedBrandData).some(
      value => value !== null && value !== undefined && value !== '' && 
      (Array.isArray(value) ? value.length > 0 : true)
    );

    if (!hasData) {
      console.warn('[Brand Extraction] No meaningful brand data extracted from website');
      return NextResponse.json(
        { 
          error: 'Unable to extract brand data from the website.',
          details: 'The website may not contain extractable brand information, or the content may be protected.',
          suggestion: 'You can manually fill in the brand information in the Brand DNA settings.'
        },
        { status: 422 }
      );
    }

    console.log('✅ Brand data extracted:', {
      hasBrandData: !!extractedBrandData,
      brandDataFields: extractedBrandData ? Object.keys(extractedBrandData).filter(k => extractedBrandData?.[k as keyof BrandData]) : [],
    });

    // Add website URL to brandData
    const brandDataWithWebsite = {
      ...extractedBrandData,
      website: normalizedWebsite,
    };

    return NextResponse.json({
      success: true,
      data: {
        brandData: brandDataWithWebsite,
      },
    });
  } catch (error) {
    console.error('Error extracting brand data:', error);
    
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
