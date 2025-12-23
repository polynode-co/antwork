/**
 * Unified Brand Extraction API Route
 * 
 * Extracts all Tier 1 (essential) and Tier 2 (important) brand data in a single request:
 * - Tier 1: Brand essentials, branding, products, metrics
 * - Tier 2: Simplified target audience (7 core fields)
 * 
 * This replaces the multiple separate extraction endpoints for faster onboarding.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import Firecrawl from '@mendable/firecrawl-js';

// ============================================================================
// SCHEMAS
// ============================================================================

const requestSchema = z.object({
  website: z.string().url(),
  workspaceId: z.string(),
});

// Unified extraction schema matching our Tier 1 + 2 data
const unifiedBrandExtractSchema = {
  type: 'object' as const,
  properties: {
    brandName: { type: 'string' as const },
    industry: { type: 'string' as const },
    tagline: { type: 'string' as const },
    mission: { type: 'string' as const },
    values: { type: 'array' as const, items: { type: 'string' as const } },
    tone: { type: 'string' as const },
    energy: { type: 'string' as const },
    competitiveDifferentiators: { type: 'string' as const },
    logo: { type: 'string' as const },
    colors: {
      type: 'object' as const,
      properties: {
        primary: { type: 'string' as const },
        secondary: { type: 'string' as const },
        accent: { type: 'string' as const },
        background: { type: 'string' as const },
        textPrimary: { type: 'string' as const },
        textSecondary: { type: 'string' as const },
      },
    },
    fonts: {
      type: 'array' as const,
      items: {
        type: 'object' as const,
        properties: {
          family: { type: 'string' as const },
        },
        required: ['family'],
      },
    },
    products: {
      type: 'array' as const,
      items: {
        type: 'object' as const,
        properties: {
          name: { type: 'string' as const },
          description: { type: 'string' as const },
          keyFeatures: { type: 'array' as const, items: { type: 'string' as const } },
          pricing: { type: 'string' as const },
        },
        required: ['name', 'description'],
      },
      maxItems: 5,
    },
    metrics: {
      type: 'array' as const,
      items: {
        type: 'object' as const,
        properties: {
          description: { type: 'string' as const },
        },
        required: ['description'],
      },
      maxItems: 10,
    },
    targetAudience: { type: 'string' as const },
    painPoints: { type: 'string' as const },
    goals: { type: 'string' as const },
    interests: { type: 'array' as const, items: { type: 'string' as const } },
    lifestyle: { type: 'array' as const, items: { type: 'string' as const } },
    ageRange: {
      type: 'array' as const,
      items: {
        type: 'string' as const,
        enum: ['All ages', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'],
      },
    },
    location: { type: 'array' as const, items: { type: 'string' as const } },
  },
};

// ============================================================================
// MAIN HANDLER
// ============================================================================

export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResponse = await verifyAuthOrRespond(request);
    if (authResponse instanceof NextResponse) {
      return authResponse;
    }
    const { userId } = authResponse;

    // Parse and validate request body
    const body = await request.json();
    const validation = requestSchema.safeParse(body);
    
    if (!validation.success) {
      return NextResponse.json(
        { error: 'Invalid request body', details: validation.error.issues },
        { status: 400 }
      );
    }

    const { website, workspaceId } = validation.data;

    console.log(`🔍 [Unified Extract] Starting extraction for: ${website}, workspace: ${workspaceId}, user: ${userId}`);

    // Check if FIRECRAWL_API_KEY is available
    if (!process.env.FIRECRAWL_API_KEY) {
      return NextResponse.json(
        { error: 'Brand extraction service is not configured. Please contact support.' },
        { status: 500 }
      );
    }

    // Initialize Firecrawl
    const firecrawl = new Firecrawl({ apiKey: process.env.FIRECRAWL_API_KEY });

    // Create detailed extraction prompt
    const extractionPrompt = `
You are a brand identity analyst. Extract comprehensive brand information from this website.

**TIER 1 - BRAND ESSENTIALS (Required):**
- brandName: The official name of the brand/company
- industry: The primary industry or sector
- tagline: The brand's tagline or slogan
- mission: The brand's mission statement or purpose
- values: Core company values (array of strings)
- tone: Brand voice tone (e.g., "professional", "friendly", "bold")
- energy: Brand energy level (e.g., "calm", "energetic", "sophisticated")
- competitiveDifferentiators: What makes this brand unique

**TIER 1 - BRANDING (Required):**
- logo: URL to the brand's logo image
- colors: Object with primary, secondary, accent, background, textPrimary, textSecondary hex codes
- fonts: Array of font families used, format: [{ family: "Font Name" }]

**TIER 1 - PRODUCTS & METRICS (Important):**
- products: Up to 5 main products/services. Each product should have:
  - name: Product name
  - description: Brief description
  - keyFeatures: Array of up to 3 key features
  - pricing: Pricing information if available
- metrics: Up to 10 business metrics or achievements, each with:
  - description: The metric (e.g., "10,000+ customers", "99% uptime")

**TIER 2 - TARGET AUDIENCE (Important):**
- targetAudience: Primary description of who the target audience is
- painPoints: Main problems or challenges they face
- goals: Key desires, needs, or aspirations
- interests: Array of hobbies, passions, areas of focus
- lifestyle: Array of lifestyle characteristics (e.g., Career-driven, Tech-savvy)
- ageRange: Array of age ranges from: All ages, 18-24, 25-34, 35-44, 45-54, 55-64, 65+
- location: Array of geographic locations

**IMPORTANT INSTRUCTIONS:**
1. Extract ACTUAL data from the website - do not make up information
2. If a field cannot be determined, omit it (leave it empty/null)
3. Focus on factual, objective information
4. For colors, extract from the actual brand colors used on the website
5. For fonts, identify the actual fonts used in the website's design
6. Products should be the main offerings, not every single item
7. Metrics should be quantifiable achievements or statistics
8. Target audience should be based on the language, imagery, and messaging used

Extract all available information accurately.
`;

    const extractionStartTime = Date.now();

    // Perform extraction using Firecrawl
    const extractionResult = await firecrawl.extract({
      urls: [website],
      prompt: extractionPrompt,
      schema: unifiedBrandExtractSchema,
      timeout: 90000, // 90 second timeout
    });

    const extractionDuration = (Date.now() - extractionStartTime) / 1000;
    console.log(`[Unified Extract] Extraction completed in ${extractionDuration.toFixed(2)}s`);

    // Check for extraction success
    if (!extractionResult.success || !extractionResult.data) {
      console.warn('[Unified Extract] Extraction failed or returned no data');
      return NextResponse.json(
        {
          error: 'Unable to extract brand data from the website.',
          details: 'The website may not contain extractable brand information, or the content may be protected.',
          suggestion: 'You can manually fill in the brand information in the Brand DNA settings.',
        },
        { status: 422 }
      );
    }

    // Type assertion for extracted data
    const extractedData = extractionResult.data as {
      brandName?: string;
      industry?: string;
      tagline?: string;
      mission?: string;
      values?: string[];
      tone?: string;
      energy?: string;
      competitiveDifferentiators?: string;
      logo?: string;
      colors?: { primary?: string; secondary?: string; accent?: string };
      fonts?: Array<{ family: string }>;
      products?: Array<{ name: string; description: string; keyFeatures?: string[]; pricing?: string }>;
      metrics?: Array<{ description: string }>;
      targetAudience?: string;
      painPoints?: string;
      goals?: string;
      interests?: string[];
      lifestyle?: string[];
      ageRange?: string[];
      location?: string[];
    };

    // Transform extracted data into our expected format
    const brandIdentity = {
      website,
      brandName: extractedData.brandName,
      industry: extractedData.industry,
      tagline: extractedData.tagline,
      mission: extractedData.mission,
      values: extractedData.values,
      tone: extractedData.tone,
      energy: extractedData.energy,
      competitiveDifferentiators: extractedData.competitiveDifferentiators,
      branding: {
        logo: extractedData.logo,
        colors: extractedData.colors,
        fonts: extractedData.fonts?.map((f) => f.family),
      },
      products: extractedData.products,
      metrics: extractedData.metrics,
    };

    const targetAudience = {
      targetAudience: extractedData.targetAudience,
      painPoints: extractedData.painPoints,
      goals: extractedData.goals,
      interests: extractedData.interests,
      lifestyle: extractedData.lifestyle,
      ageRange: extractedData.ageRange,
      location: extractedData.location,
    };

    // Check if we have at least some meaningful data
    const hasMeaningfulData = 
      brandIdentity.brandName || 
      brandIdentity.branding?.logo || 
      brandIdentity.branding?.colors || 
      (brandIdentity.products && brandIdentity.products.length > 0);

    if (!hasMeaningfulData) {
      console.warn('[Unified Extract] No meaningful data extracted');
      return NextResponse.json(
        {
          error: 'Unable to extract sufficient brand data from the website.',
          details: 'The extraction completed but did not find enough brand information.',
          suggestion: 'You can manually fill in the brand information in the Brand DNA settings.',
        },
        { status: 422 }
      );
    }

    console.log('✅ [Unified Extract] Success:', {
      hasBrandName: !!brandIdentity.brandName,
      hasLogo: !!brandIdentity.branding?.logo,
      hasColors: !!brandIdentity.branding?.colors,
      productsCount: brandIdentity.products?.length || 0,
      metricsCount: brandIdentity.metrics?.length || 0,
      hasTargetAudience: !!targetAudience.targetAudience,
    });

    return NextResponse.json({
      success: true,
      data: {
        brandIdentity,
        targetAudience,
      },
    });
  } catch (error) {
    console.error('[Unified Extract] Error:', error);
    
    // Handle specific error types
    if (error instanceof Error) {
      if (error.message.includes('timeout')) {
        return NextResponse.json(
          {
            error: 'Extraction timeout',
            details: 'The website took too long to analyze. Please try again or enter information manually.',
          },
          { status: 408 }
        );
      }
    }

    return NextResponse.json(
      {
        error: 'Internal server error during brand extraction',
        suggestion: 'Please try again or fill in the information manually.',
      },
      { status: 500 }
    );
  }
}
