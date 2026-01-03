/**
 * Quick Branding Extraction API Route
 * 
 * Fast, minimal extraction for onboarding using Firecrawl branding format:
 * - Logo URL (saved to media library)
 * - Color Palette (6 colors: primary, secondary, accent, background, textPrimary, textSecondary)
 * - Typography (primary font, heading font)
 * - Brand name (from URL/metadata)
 * - Tagline (if available)
 * 
 * Skips: mission, values, target audience, products
 * These will be queried dynamically from Vertex AI Search after indexing
 * 
 * Expected time: ~30-40 seconds
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { adminDb, admin, initializeAdmin } from '@/lib/firebase-admin';
import { getConfig } from '@/lib/config';
import { 
  getFirecrawl, 
  withTimeout, 
  withRetry,
  normalizeUrl,
  extractDomain,
  handleExtractionError,
  isInsufficientCreditsError
} from '../shared';

interface QuickBrandingInfo {
  logo?: string;
  colors?: {
    primary?: string;
    secondary?: string;
    accent?: string;
    background?: string;
    textPrimary?: string;
    textSecondary?: string;
  };
  typography?: {
    primaryFont?: string;
    headingFont?: string;
  };
  brandName?: string;
  tagline?: string;
}

/**
 * Check if logo URL is a valid brand logo (not a social media logo)
 * More permissive - accepts any logo that isn't from social media sites
 */
function isValidBrandLogo(logoUrl: string | undefined, targetDomain: string | null): boolean {
  if (!logoUrl) {
    return false;
  }

  try {
    const logoUrl_lower = logoUrl.toLowerCase();
    const logoUrlObj = new URL(logoUrl);
    const logoDomain = logoUrlObj.hostname.replace(/^www\./, '').toLowerCase();

    // List of social media platform names to filter out
    const socialMediaKeywords = [
      'linkedin', 'facebook', 'twitter', 'x.com', 'instagram',
      'youtube', 'tiktok', 'pinterest', 'reddit', 'threads',
      'snapchat', 'whatsapp', 'telegram', 'discord', 'slack',
    ];

    // Check if logo URL or domain contains social media platform names
    const isSocialMediaLogo = socialMediaKeywords.some(keyword => 
      logoDomain.includes(keyword) || logoUrl_lower.includes(keyword)
    );

    if (isSocialMediaLogo) {
      console.log('[Quick Extraction] Rejected - social media logo:', logoUrl);
      return false;
    }

    // Accept all other logos (CDNs, hosting services, target domain, etc.)
    console.log('[Quick Extraction] Logo validated:', logoUrl);
    return true;
  } catch (error) {
    // If URL parsing fails, be permissive and accept it anyway
    // The download attempt will fail if it's truly invalid
    console.warn('[Quick Extraction] Could not parse logo URL, accepting anyway:', logoUrl, error);
    return true;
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
    console.log('[Quick Extraction] Downloading logo from:', logoUrl);

    const response = await withRetry(
      async () => {
        const res = await withTimeout(
          fetch(logoUrl),
          15000,
          'Logo download'
        );
        if (!res.ok) {
          throw new Error(`Failed to download logo: ${res.status}`);
        }
        return res;
      },
      {
        maxRetries: 2,
        initialDelay: 1000,
        maxDelay: 3000,
        operation: 'Logo download',
      }
    );

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    
    // Validate buffer size (10MB max, 100 bytes min)
    if (buffer.length > 10 * 1024 * 1024 || buffer.length < 100) {
      console.warn('[Quick Extraction] Invalid logo file size:', buffer.length);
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

    await file.save(buffer, {
      metadata: { contentType },
    });

    const encodedPath = encodeURIComponent(storagePath);
    const downloadUrl = `https://firebasestorage.googleapis.com/v0/b/${config.firebase.storageBucket}/o/${encodedPath}?alt=media`;

    // Save metadata to Firestore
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

    console.log('[Quick Extraction] Logo saved to media library:', downloadUrl);
    return downloadUrl;
  } catch (error) {
    console.error('[Quick Extraction] Error saving logo:', error);
    return null;
  }
}

/**
 * Extract quick branding using Firecrawl
 */
async function extractQuickBrandingFromWebsite(url: string): Promise<QuickBrandingInfo> {
  try {
    const normalizedUrl = normalizeUrl(url);
    console.log('[Quick Extraction] Scraping website:', normalizedUrl);
    
    const firecrawl = getFirecrawl();
    
    // Fast scrape - just branding format (30-40 seconds)
    const scrapeResult = await withRetry(
      async () => {
        return await withTimeout(
          firecrawl.scrape(normalizedUrl, {
            formats: ['branding'],
            timeout: 45000, // 45s Firecrawl timeout
          }),
          40000, // 40 seconds overall timeout
          'Quick branding scrape'
        );
      },
      {
        maxRetries: 1, // Only retry once for speed
        initialDelay: 1000,
        maxDelay: 2000,
        operation: 'Quick branding scrape',
      }
    );

    console.log('[Quick Extraction] Scrape completed');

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
        };
      };
    };

    // Validate logo
    const targetDomain = extractDomain(normalizedUrl);
    const rawLogoUrl = branding.logo || branding.images?.logo;
    let validatedLogo: string | undefined = undefined;
    
    if (rawLogoUrl && isValidBrandLogo(rawLogoUrl, targetDomain)) {
      validatedLogo = rawLogoUrl;
      console.log('[Quick Extraction] Logo validated:', validatedLogo);
    }

    // Extract brand name from domain
    let brandName: string | undefined;
    try {
      const domain = new URL(normalizedUrl).hostname.replace(/^www\./, '');
      const parts = domain.split('.');
      brandName = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
    } catch {
      brandName = undefined;
    }

    // Extract typography information
    let primaryFont: string | undefined;
    let headingFont: string | undefined;
    
    if (branding.typography?.fontFamilies) {
      primaryFont = branding.typography.fontFamilies.primary;
      headingFont = branding.typography.fontFamilies.heading;
    } else if (branding.fonts && Array.isArray(branding.fonts) && branding.fonts.length > 0) {
      // Fallback to fonts array if fontFamilies not available
      const firstFont = branding.fonts[0];
      primaryFont = typeof firstFont === 'string' ? firstFont : (firstFont as { family?: string }).family;
      if (branding.fonts.length > 1) {
        const secondFont = branding.fonts[1];
        headingFont = typeof secondFont === 'string' ? secondFont : (secondFont as { family?: string }).family;
      }
    }

    const quickBranding: QuickBrandingInfo = {
      logo: validatedLogo,
      colors: {
        primary: branding.colors?.primary,
        secondary: branding.colors?.secondary,
        accent: branding.colors?.accent,
        background: branding.colors?.background,
        textPrimary: branding.colors?.textPrimary,
        textSecondary: branding.colors?.textSecondary,
      },
      typography: (primaryFont || headingFont) ? {
        primaryFont,
        headingFont,
      } : undefined,
      brandName,
    };

    console.log('[Quick Extraction] Extracted:', {
      hasLogo: !!quickBranding.logo,
      hasColors: !!(quickBranding.colors?.primary),
      colorCount: Object.values(quickBranding.colors || {}).filter(Boolean).length,
      hasTypography: !!(quickBranding.typography),
      brandName: quickBranding.brandName,
    });

    return quickBranding;
  } catch (error) {
    console.error('[Quick Extraction] Error:', error);
    
    if (isInsufficientCreditsError(error)) {
      return {
        logo: undefined,
        colors: undefined,
        brandName: undefined,
      };
    }
    
    throw error;
  }
}

export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { userId } = authResult;
    const body = await request.json();
    const { website, workspaceId } = body;

    if (!website || !workspaceId) {
      return NextResponse.json(
        { error: 'Website URL and Workspace ID are required' },
        { status: 400 }
      );
    }

    console.log(`🚀 Quick brand extraction for: ${website}`);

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

    const startTime = Date.now();
    const extractedBranding = await extractQuickBrandingFromWebsite(normalizedWebsite);
    const duration = Date.now() - startTime;
    
    console.log(`[Quick Extraction] Completed in ${(duration / 1000).toFixed(2)}s`);
    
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
    if (extractedBranding.logo) {
      console.log('[Quick Extraction] Saving logo to media library...');
      const savedLogoUrl = await saveLogoToMediaLibrary(
        extractedBranding.logo,
        workspaceId,
        userId
      );
      
      if (savedLogoUrl) {
        extractedBranding.logo = savedLogoUrl;
        console.log('[Quick Extraction] Logo URL updated to media library URL');
      }
    }

    // Restructure data to match ExtractedBrandData interface
    // ExtractedBrandData expects: { branding: {...}, brandData: { brandName, tagline } }
    const { brandName, tagline, ...brandingOnly } = extractedBranding;
    
    // Only include brandData if we have at least one field
    const brandData = (brandName || tagline) ? {
      brandName: brandName || undefined,
      tagline: tagline || undefined,
    } : undefined;
    
    return NextResponse.json({
      success: true,
      data: {
        branding: brandingOnly, // logo, colors, typography
        ...(brandData ? { brandData } : {}),
      },
      extractionTime: duration,
    });
  } catch (error) {
    console.error('[Quick Extraction] Error:', error);
    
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

