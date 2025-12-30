/**
 * Products & Services Extraction API Route
 * 
 * Extracts up to 5 main products or services from a brand's website
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import Firecrawl from '@mendable/firecrawl-js';
import { isInsufficientCreditsError, handleExtractionError } from '../shared';

// ============================================================================
// SCHEMAS
// ============================================================================

const requestSchema = z.object({
  website: z.string().url(),
  workspaceId: z.string().optional(),
});

const productServiceSchema = z.object({
  name: z.string().describe('Product or service name'),
  description: z.string().describe('Brief description of the product/service'),
  keyFeatures: z.array(z.string()).optional().describe('Array of up to 3 key features'),
  pricing: z.string().optional().describe('Pricing information if available'),
});

type ProductService = z.infer<typeof productServiceSchema>;

// JSON Schema for Firecrawl extraction
const productsExtractSchema = {
  type: 'object' as const,
  properties: {
    products: {
      type: 'array' as const,
      items: {
        type: 'object' as const,
        properties: {
          name: { type: 'string' as const },
          description: { type: 'string' as const },
          keyFeatures: { 
            type: 'array' as const, 
            items: { type: 'string' as const },
            maxItems: 3
          },
          pricing: { type: 'string' as const },
        },
        required: ['name', 'description'],
      },
      maxItems: 5,
    },
  },
};

// Helper function to extract data from Firecrawl result
function extractDataFromResult(result: unknown): unknown {
  if (!result) return null;
  
  // Handle Firecrawl's response structure
  if (typeof result === 'object' && result !== null) {
    if ('data' in result) {
      return (result as { data: unknown }).data;
    }
    return result;
  }
  
  return result;
}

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

    console.log(`[Products Extract] Starting for: ${website}, user: ${userId}, workspace: ${workspaceId || 'none'}`);

    // Check if FIRECRAWL_API_KEY is available
    if (!process.env.FIRECRAWL_API_KEY) {
      return NextResponse.json(
        { error: 'Product extraction service is not configured. Please contact support.' },
        { status: 500 }
      );
    }

    // Initialize Firecrawl
    const firecrawl = new Firecrawl({ apiKey: process.env.FIRECRAWL_API_KEY });

    // Normalize URL
    const normalizedUrl = website.startsWith('http') ? website : `https://${website}`;

    // Create extraction prompt
    const extractionPrompt = `
Extract the main products and/or services offered by this brand/company from the website.

**INSTRUCTIONS:**
1. Extract up to 5 primary products or services
2. Focus on the MAIN offerings, not every single item
3. For each product/service, provide:
   - name: The official product/service name
   - description: A brief, clear description (1-2 sentences)
   - keyFeatures: Up to 3 key features or highlights (optional)
   - pricing: Pricing information if clearly stated (optional)

**IMPORTANT:**
- Only extract ACTUAL products/services mentioned on the website
- Do NOT make up or invent products
- If the website doesn't clearly state products/services, return an empty products array
- Be accurate and factual
- For software/SaaS products, include key features
- For physical products, include notable characteristics
- For services, include what's included or scope

Extract the products/services now.
`;

    const extractionStartTime = Date.now();

    // Perform extraction using Firecrawl
    let extractionResult;
    try {
      extractionResult = await firecrawl.extract({
        urls: [normalizedUrl],
        prompt: extractionPrompt,
        schema: productsExtractSchema,
        timeout: 60000, // 60 second timeout
      });
    } catch (error) {
      // Handle insufficient credits error gracefully
      if (isInsufficientCreditsError(error)) {
        console.warn('[Products Extract] Insufficient credits - returning empty products');
        const errorResponse = handleExtractionError(error);
        return NextResponse.json(
          {
            error: errorResponse.error,
            ...(errorResponse.details && { details: errorResponse.details }),
            suggestion: errorResponse.suggestion,
            data: { products: [] } // Return empty products array instead of failing
          },
          { status: errorResponse.status }
        );
      }
      throw error; // Re-throw other errors
    }

    const extractionDuration = (Date.now() - extractionStartTime) / 1000;
    console.log(`[Products Extract] Extraction completed in ${extractionDuration.toFixed(2)}s`);

    // Check for extraction success
    if (!extractionResult.success) {
      console.warn('[Products Extract] Extraction failed');
      return NextResponse.json(
        {
          error: 'Unable to extract products data from the website.',
          details: 'The website may not contain extractable product information.',
        },
        { status: 422 }
      );
    }

    // Extract data from result
    const rawData = extractDataFromResult(extractionResult.data);
    
    if (!rawData || typeof rawData !== 'object') {
      console.warn('[Products Extract] No data returned');
      return NextResponse.json({ success: true, data: { products: [] } });
    }

    // Type assertion and validation
    const extractedData = rawData as { products?: unknown[] };
    const products: ProductService[] = [];

    if (Array.isArray(extractedData.products)) {
      for (const product of extractedData.products.slice(0, 5)) {
        try {
          const validatedProduct = productServiceSchema.parse(product);
          products.push(validatedProduct);
        } catch (error) {
          console.warn('[Products Extract] Invalid product data:', error);
          // Skip invalid products
        }
      }
    }

    console.log(`[Products Extract] Successfully extracted ${products.length} products`);

    return NextResponse.json({
      success: true,
      data: { products },
    });
  } catch (error) {
    console.error('[Products Extract] Error:', error);
    
    // Handle insufficient credits error
    if (isInsufficientCreditsError(error)) {
      const errorResponse = handleExtractionError(error);
      return NextResponse.json(
        {
          error: errorResponse.error,
          ...(errorResponse.details && { details: errorResponse.details }),
          suggestion: errorResponse.suggestion,
          data: { products: [] } // Return empty products array instead of failing
        },
        { status: errorResponse.status }
      );
    }
    
    // Handle specific error types
    if (error instanceof Error) {
      if (error.message.includes('timeout')) {
        return NextResponse.json(
          {
            error: 'Extraction timeout',
            details: 'The website took too long to analyze. Please try again.',
          },
          { status: 408 }
        );
      }
    }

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

