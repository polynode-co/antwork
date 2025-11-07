import { NextRequest, NextResponse } from 'next/server';
import Firecrawl from '@mendable/firecrawl-js';
import { adminAuth } from '@/lib/firebase-admin';

// Initialize Firecrawl
const firecrawl = new Firecrawl({ 
  apiKey: process.env.FIRECRAWL_API_KEY || '' 
});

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
}

interface ExtractedBrandInfo {
  branding: BrandingInfo;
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
 * Extract brand information using Firecrawl branding extraction
 */
async function extractBrandInfoFromWebsite(url: string): Promise<ExtractedBrandInfo> {
  try {
    const normalizedUrl = normalizeUrl(url);
    
    console.log('[Brand Extraction] Scraping website with Firecrawl:', normalizedUrl);
    
    const result = await firecrawl.scrape(normalizedUrl, {
      formats: ['branding']
    });

    console.log('[Brand Extraction] Firecrawl response received');

    // Extract branding information from Firecrawl response
    const branding = result.branding || {};
    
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

    console.log('[Brand Extraction] Successfully extracted branding info:', {
      hasLogo: !!extractedBranding.logo,
      hasColors: !!extractedBranding.colors,
      fontCount: extractedBranding.fonts?.length || 0,
      hasTypography: !!extractedBranding.typography,
    });

    return {
      branding: extractedBranding,
    };
  } catch (error) {
    console.error('Error extracting brand info with Firecrawl:', error);
    throw error;
  }
}

export async function POST(request: NextRequest) {
  try {
    // Verify Firebase auth token
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Unauthorized - No token provided' },
        { status: 401 }
      );
    }

    const token = authHeader.split('Bearer ')[1];
    try {
      await adminAuth.verifyIdToken(token);
    } catch (error) {
      console.error('Token verification failed:', error);
      return NextResponse.json(
        { error: 'Unauthorized - Invalid token' },
        { status: 401 }
      );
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

    console.log(`🔍 Extracting brand info for website: ${website}, workspace: ${workspaceId}`);

    // Extract brand information using Firecrawl
    const extractedInfo = await extractBrandInfoFromWebsite(website);

    console.log('✅ Brand information extracted:', {
      hasLogo: !!extractedInfo.branding.logo,
      hasColors: !!extractedInfo.branding.colors,
      fontCount: extractedInfo.branding.fonts?.length || 0,
    });

    return NextResponse.json({
      success: true,
      data: extractedInfo,
    });
  } catch (error) {
    console.error('Error extracting brand information:', error);
    
    // Provide user-friendly error messages
    if (error instanceof Error) {
      if (error.message.includes('fetch failed') || error.message.includes('timeout') || error.message.includes('ENOTFOUND')) {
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
