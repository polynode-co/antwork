/**
 * Branding Extraction API Route
 * 
 * Extracts branding information (logo, colors, fonts, typography) from websites using Firecrawl.
 * This is the safe, fast extraction used during workspace creation and onboarding.
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { adminDb, admin, initializeAdmin } from '@/lib/firebase-admin';
import { getConfig } from '@/lib/config';
import { 
  getFirecrawl, 
  getOrCreateExtraction, 
  withTimeout, 
  withRetry, 
  normalizeUrl, 
  extractDomain, 
  validateUrl,
  handleExtractionError,
  isInsufficientCreditsError
} from '../shared';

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

/**
 * Check if logo URL is a valid brand logo (not a social media logo)
 */
function isValidBrandLogo(logoUrl: string | undefined, targetDomain: string | null): boolean {
  if (!logoUrl || !targetDomain) {
    return false;
  }

  try {
    const logoUrlObj = new URL(logoUrl);
    const logoDomain = logoUrlObj.hostname.replace(/^www\./, '');
    const logoPath = logoUrlObj.pathname.toLowerCase();

    // List of social media platform names to filter out
    const socialMediaKeywords = [
      'linkedin',
      'facebook',
      'twitter',
      'x.com',
      'instagram',
      'youtube',
      'tiktok',
      'pinterest',
      'reddit',
      'threads',
      'snapchat',
      'whatsapp',
      'telegram',
      'discord',
      'slack',
    ];

    // Check if logo path contains social media platform names
    const isSocialMediaLogo = socialMediaKeywords.some(keyword => 
      logoPath.includes(keyword) || logoDomain.includes(keyword)
    );

    if (isSocialMediaLogo) {
      console.log('[Brand Extraction] Rejected logo - appears to be social media logo:', logoUrl);
      return false;
    }

    // Check if logo is from the target domain or a known CDN/image hosting service
    const isFromTargetDomain = logoDomain === targetDomain || logoDomain.endsWith(`.${targetDomain}`);
    
    // Also allow common CDN/image hosting services
    const allowedCDNs = [
      'cdn.jsdelivr.net',
      'unpkg.com',
      'cdnjs.cloudflare.com',
      'fonts.googleapis.com',
      'fonts.gstatic.com',
      's3.amazonaws.com',
      'cloudfront.net',
      'imgur.com',
      'i.imgur.com',
    ];
    
    const isFromCDN = allowedCDNs.some(cdn => logoDomain.includes(cdn));

    if (!isFromTargetDomain && !isFromCDN) {
      console.log('[Brand Extraction] Rejected logo - not from target domain or allowed CDN:', logoUrl, 'target domain:', targetDomain);
      return false;
    }

    return true;
  } catch (error) {
    console.warn('[Brand Extraction] Error validating logo URL:', logoUrl, error);
    return false;
  }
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

    // Download the logo image with retry logic
    const response = await withRetry(
      async () => {
        const res = await withTimeout(
          fetch(logoUrl),
          15000, // 15 second timeout for logo download
          'Logo download'
        );
        if (!res.ok) {
          throw new Error(`Failed to download logo: ${res.status} ${res.statusText}`);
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
    
    // Validate buffer size (reject files larger than 10MB or smaller than 100 bytes)
    if (buffer.length > 10 * 1024 * 1024) {
      console.warn('[Brand Extraction] Logo file too large:', buffer.length, 'bytes');
      return null;
    }
    if (buffer.length < 100) {
      console.warn('[Brand Extraction] Logo file too small (likely invalid):', buffer.length, 'bytes');
      return null;
    }
    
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
 * Extract branding information using Firecrawl
 */
async function extractBrandingFromWebsite(url: string): Promise<BrandingInfo> {
  try {
    const normalizedUrl = normalizeUrl(url);
    
    console.log('[Brand Extraction] Scraping website branding with Firecrawl:', normalizedUrl);
    
    // Validate URL first (quick check - many false negatives expected)
    const isAccessible = await validateUrl(normalizedUrl);
    if (!isAccessible) {
      console.warn('[Brand Extraction] URL validation failed (site may have strict security), attempting extraction anyway...');
    } else {
      console.log('[Brand Extraction] URL validation passed, proceeding with extraction');
    }
    
    // Get Firecrawl client
    const firecrawl = getFirecrawl();
    
    // Get branding information (most critical and reliable)
    console.log('[Brand Extraction] Fetching branding information...');
    let scrapeResult: { branding?: Record<string, unknown> } = { branding: {} };
    
    try {
      scrapeResult = await withRetry(
        async () => {
          return await withTimeout(
            firecrawl.scrape(normalizedUrl, {
              formats: ['branding'],
              timeout: 60000, // 60s Firecrawl timeout (fastest - just scrapes for logo/colors)
            }),
            50000, // 50 seconds overall timeout
            'Branding scrape'
          );
        },
        {
          maxRetries: 2, // Retry once on failure
          initialDelay: 1000,
          maxDelay: 3000,
          operation: 'Branding scrape with retry',
        }
      );
      console.log('[Brand Extraction] ✓ Branding scrape completed successfully');
    } catch (primaryError) {
      console.error('[Brand Extraction] ✗ Branding scrape failed after retries:', primaryError);
      
      // Don't retry fallback if it's an insufficient credits error
      if (isInsufficientCreditsError(primaryError)) {
        throw primaryError; // Re-throw to be handled by caller
      }
      
      // Fallback: Try with markdown + links format as last resort
      console.log('[Brand Extraction] Attempting fallback with markdown format...');
      try {
        const fallbackResult = await withTimeout(
          firecrawl.scrape(normalizedUrl, {
            formats: ['markdown', 'links'],
            timeout: 45000, // 45s timeout for fallback
          }),
          35000, // 35 seconds overall timeout
          'Fallback markdown scrape'
        );
        console.log('[Brand Extraction] ✓ Fallback scrape completed');
        // Extract what we can from markdown/links (won't have full branding but better than nothing)
        scrapeResult = fallbackResult as { branding?: Record<string, unknown> };
      } catch (fallbackError) {
        console.error('[Brand Extraction] ✗ Fallback scrape also failed:', fallbackError);
        // Continue with empty branding
        throw primaryError; // Throw original error
      }
    }

    // Extract branding information from Firecrawl response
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
      personality?: string | Record<string, unknown>;
    };
    
    // Extract and validate logo
    const targetDomain = extractDomain(normalizedUrl);
    const rawLogoUrl = branding.logo || branding.images?.logo;
    let validatedLogo: string | undefined = undefined;
    
    if (rawLogoUrl) {
      console.log('[Brand Extraction] Found logo URL:', rawLogoUrl);
      if (isValidBrandLogo(rawLogoUrl, targetDomain)) {
        validatedLogo = rawLogoUrl;
        console.log('[Brand Extraction] Logo validated successfully');
      } else {
        console.log('[Brand Extraction] Logo validation failed - not using logo');
      }
    } else {
      console.log('[Brand Extraction] No logo found in branding scrape result');
    }
    
    // Extract only the fields we need: logo, colors, fonts, typography
    const extractedBranding: BrandingInfo = {
      logo: validatedLogo,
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

    return extractedBranding;
  } catch (error) {
    console.error('Error extracting branding info with Firecrawl:', error);
    
    // Handle insufficient credits error gracefully
    if (isInsufficientCreditsError(error)) {
      console.warn('[Brand Extraction] Insufficient credits - returning empty branding');
      // Return empty branding instead of throwing
      return {
        logo: undefined,
        colors: undefined,
        fonts: undefined,
        typography: undefined,
      };
    }
    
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

    console.log(`🔍 Extracting branding info for website: ${website}, workspace: ${workspaceId}`);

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
      new URL(normalizedWebsite); // Validate URL format
    } catch {
      console.error('[Brand Extraction] Invalid URL format:', website);
      return NextResponse.json(
        { error: 'Invalid website URL format. Please provide a valid URL (e.g., https://example.com).' },
        { status: 400 }
      );
    }

    // Extract branding information using Firecrawl with overall timeout
    // Uses request deduplication to prevent multiple simultaneous requests for the same URL
    const extractionStartTime = Date.now();
    let extractedBranding: BrandingInfo;
    
    try {
      extractedBranding = await getOrCreateExtraction(
        normalizedWebsite,
        () => withTimeout(
          extractBrandingFromWebsite(normalizedWebsite),
          120000, // 2 minutes overall timeout
          'Branding extraction'
        ),
        'branding' // Unique identifier for this extraction type
      );
      const extractionDuration = Date.now() - extractionStartTime;
      console.log(`[Brand Extraction] ✓ Branding extraction completed in ${(extractionDuration / 1000).toFixed(2)}s`);
    } catch (error) {
      const extractionDuration = Date.now() - extractionStartTime;
      console.error(`[Brand Extraction] ✗ Branding extraction failed after ${(extractionDuration / 1000).toFixed(2)}s:`, error);
      throw error;
    }
    
    // Validate that we got at least some data
    const hasAnyData = 
      extractedBranding.logo ||
      extractedBranding.colors ||
      extractedBranding.fonts?.length ||
      extractedBranding.typography;
    
    if (!hasAnyData) {
      console.warn('[Brand Extraction] No branding data extracted from website');
      return NextResponse.json(
        { error: 'Unable to extract branding information from the website. The website may not be accessible or may not contain extractable branding content.' },
        { status: 422 }
      );
    }

    // If logo was extracted, save it to media library
    if (extractedBranding.logo) {
      console.log('[Brand Extraction] Saving extracted logo to media library...');
      const savedLogoUrl = await saveLogoToMediaLibrary(
        extractedBranding.logo,
        workspaceId,
        userId
      );
      
      if (savedLogoUrl) {
        // Replace the original logo URL with the saved media library URL
        extractedBranding.logo = savedLogoUrl;
        console.log('[Brand Extraction] Logo saved to media library and URL updated');
      } else {
        console.warn('[Brand Extraction] Failed to save logo to media library, keeping original URL');
      }
    }

    console.log('✅ Branding information extracted:', {
      hasLogo: !!extractedBranding.logo,
      hasColors: !!extractedBranding.colors,
      fontCount: extractedBranding.fonts?.length || 0,
      hasTypography: !!extractedBranding.typography,
    });

    return NextResponse.json({
      success: true,
      data: {
        branding: extractedBranding,
      },
    });
  } catch (error) {
    console.error('Error extracting branding information:', error);
    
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
