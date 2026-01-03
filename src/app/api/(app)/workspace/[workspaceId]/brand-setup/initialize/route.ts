import { NextRequest, NextResponse } from 'next/server';
import { adminAuth } from '@/lib/firebase-admin';
import { getConfig } from '@/lib/config';
import { 
  getFirecrawl, 
  withTimeout, 
  withRetry,
  normalizeUrl,
  extractDomain,
  handleExtractionError,
  isInsufficientCreditsError
} from '@/app/api/(app)/ai/brand/extract/shared';
import { initializeAdmin, adminDb, admin } from '@/lib/firebase-admin';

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
    fontFamilies?: {
      primary?: string;
      heading?: string;
    };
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
    console.log('[Brand Setup] Logo validation: no URL provided');
    return false;
  }
  
  // List of social media sites to exclude
  const socialLogos = [
    'facebook.com', 'twitter.com', 'x.com', 'linkedin.com',
    'instagram.com', 'youtube.com', 'tiktok.com', 'pinterest.com',
    'reddit.com', 'threads.net', 'snapchat.com', 'discord.com'
  ];
  
  try {
    const logoUrl_lower = logoUrl.toLowerCase();
    const logoHostname = new URL(logoUrl).hostname.toLowerCase();
    
    console.log('[Brand Setup] Validating logo:', { url: logoUrl, hostname: logoHostname });
    
    // Check if it's a social media logo (in URL or hostname)
    const isSocialMediaLogo = socialLogos.some(social => 
      logoHostname.includes(social) || logoUrl_lower.includes(social)
    );
    
    if (isSocialMediaLogo) {
      console.log('[Brand Setup] Rejected - social media logo:', logoUrl);
      return false;
    }
    
    // Accept all other logos (CDNs, hosting services, etc.)
    console.log('[Brand Setup] Accepted logo from:', logoHostname);
    return true;
  } catch (error) {
    // If URL parsing fails, be permissive and accept it anyway
    // The download attempt will fail if it's truly invalid
    console.warn('[Brand Setup] Could not parse logo URL, accepting anyway:', logoUrl, error);
    return true;
  }
}

/**
 * Save logo to Firebase Storage media library
 */
async function saveLogoToMediaLibrary(
  logoUrl: string,
  workspaceId: string,
  userId: string
): Promise<string | null> {
  try {
    initializeAdmin();
    const bucket = admin.storage().bucket();
    
    // Download the logo
    const response = await fetch(logoUrl);
    if (!response.ok) {
      console.warn('[Brand Setup] Failed to download logo:', response.statusText);
      return null;
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    const contentType = response.headers.get('content-type') || 'image/png';
    
    // Determine file extension
    let extension = 'png';
    if (contentType.includes('jpeg') || contentType.includes('jpg')) extension = 'jpg';
    else if (contentType.includes('png')) extension = 'png';
    else if (contentType.includes('svg')) extension = 'svg';
    else if (contentType.includes('webp')) extension = 'webp';

    // Generate unique filename
    const filename = `logo-${Date.now()}.${extension}`;
    const filePath = `workspaces/${workspaceId}/media/${filename}`;

    // Upload to Firebase Storage
    const file = bucket.file(filePath);
    await file.save(buffer, {
      metadata: {
        contentType,
        metadata: {
          uploadedBy: userId,
          uploadedAt: new Date().toISOString(),
          source: 'brand-extraction',
        },
      },
    });

    // Make the file publicly accessible
    await file.makePublic();

    // Get the public URL
    const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(filePath)}?alt=media`;
    
    console.log('[Brand Setup] Logo saved to media library:', publicUrl);
    return publicUrl;
  } catch (error) {
    console.error('[Brand Setup] Error saving logo to media library:', error);
    return null;
  }
}

/**
 * Map website pages using Firecrawl
 */
async function mapWebsitePages(url: string, workspaceId: string): Promise<Array<{url: string; title?: string; description?: string}>> {
  const firecrawl = getFirecrawl();
  
  try {
    console.log('[Brand Setup] Mapping website pages:', url);
    
    const mapResult = await withTimeout(
      firecrawl.map(url, {
        includeSubdomains: false,
        limit: 100,
      }) as Promise<{ links?: string[] }>,
      30000,
      'Firecrawl map timeout'
    );
    
    const allLinks = mapResult?.links || [];
    console.log('[Brand Setup] Found', allLinks.length, 'pages');
    
    // Convert to the format expected by client
    // Handle both string URLs and object formats from Firecrawl
    const pages = allLinks.map((link: string | { url: string; title?: string; description?: string }) => {
      if (typeof link === 'string') {
        return {
          url: link,
          title: undefined,
          description: undefined,
        };
      } else {
        // Link is already an object with url, title, description
        return {
          url: link.url,
          title: link.title,
          description: link.description,
        };
      }
    });
    
    return pages;
  } catch (error) {
    console.error('[Brand Setup] Error mapping website:', error);
    // Return empty array on error - setup can continue without pages
    return [];
  }
}

/**
 * Extract branding information from website using Firecrawl
 */
async function extractQuickBrandingFromWebsite(url: string): Promise<QuickBrandingInfo> {
  const config = getConfig();
  const firecrawl = getFirecrawl();
  const targetDomain = extractDomain(url);
  
  console.log('[Brand Setup] Scraping website:', url);
  
  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:190',message:'ENTRY extractQuickBrandingFromWebsite',data:{url,targetDomain},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A,E'})}).catch(()=>{});
  // #endregion
  
  try {
    const scrapeResult = await withRetry(
      async (attemptNum: number) => {
        console.log(`[Brand Setup] Quick branding scrape - Attempt ${attemptNum}/1`);
        
        return await withTimeout(
          firecrawl.scrape(url, {
            formats: ['branding'],
          }) as Promise<{ branding?: QuickBrandingInfo }>,
          30000,
          'Firecrawl scrape timeout'
        );
      },
      1,
      1000
    );
    
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:215',message:'AFTER scrape',data:{hasScrapeResult:!!scrapeResult,hasBranding:!!scrapeResult?.branding,brandingKeys:scrapeResult?.branding?Object.keys(scrapeResult.branding):[],logoFromScrape:scrapeResult?.branding?.logo,fullBranding:JSON.stringify(scrapeResult?.branding)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
    // #endregion
    
    if (!scrapeResult?.branding) {
      console.warn('[Brand Setup] No branding data returned from scrape');
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:218',message:'NO_BRANDING_DATA',data:{scrapeResult:JSON.stringify(scrapeResult)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
      // #endregion
      return {
        logo: undefined,
        colors: undefined,
        brandName: undefined,
      };
    }

    const branding = scrapeResult.branding;
    
    // Validate logo URL
    const logoUrl = branding.logo;
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:228',message:'BEFORE logo validation',data:{logoUrl,targetDomain},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
    // #endregion
    if (logoUrl) {
      const isValid = isValidBrandLogo(logoUrl, targetDomain);
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:232',message:'AFTER logo validation',data:{logoUrl,isValid,targetDomain},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
      // #endregion
      if (!isValid) {
        console.log('[Brand Setup] Logo URL rejected:', logoUrl);
        branding.logo = undefined;
      } else {
        console.log('[Brand Setup] Logo URL accepted:', logoUrl);
      }
    } else {
      console.log('[Brand Setup] No logo found in branding data');
    }
    
    // Extract typography if available
    const typography = branding.typography;
    console.log('[Brand Setup] Typography data:', typography);
    
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:249',message:'EXIT extractQuickBrandingFromWebsite',data:{finalLogo:branding.logo,hasColors:!!branding.colors,hasBrandName:!!branding.brandName},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A,B'})}).catch(()=>{});
    // #endregion
    
    return {
      logo: branding.logo,
      colors: branding.colors,
      typography: typography,
      brandName: branding.brandName,
      tagline: branding.tagline,
    };
  } catch (error: unknown) {
    console.error('[Brand Setup] Extraction error:', error);
    
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:263',message:'EXTRACTION_ERROR',data:{error:error instanceof Error?error.message:String(error),errorStack:error instanceof Error?error.stack:undefined},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E'})}).catch(()=>{});
    // #endregion
    
    if (isInsufficientCreditsError(error)) {
      throw error;
    }
    
    return {
      logo: undefined,
      colors: undefined,
      brandName: undefined,
    };
  }
}

/**
 * Initialize brand setup - extracts brand data from website
 * POST /api/workspace/[workspaceId]/brand-setup/initialize
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params;
    const authHeader = request.headers.get('authorization');
    const internalSecret = request.headers.get('x-internal-secret');
    
    // Allow internal server-to-server calls (from webhook) or authenticated user calls
    const isInternalCall = internalSecret === process.env.INTERNAL_API_SECRET;
    let userId: string | undefined;
    
    if (!isInternalCall) {
      // Verify user authentication
      const token = authHeader?.replace('Bearer ', '');
      if (!token) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      const decodedToken = await adminAuth.verifyIdToken(token);
      userId = decodedToken.uid;

      // Get the workspace to verify ownership
      const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
      const workspaceDoc = await workspaceRef.get();

      if (!workspaceDoc.exists) {
        return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
      }

      const workspaceData = workspaceDoc.data();
      
      // Check if user is owner or admin
      const isOwner = workspaceData?.ownerId === userId;
      const memberDetails = workspaceData?.memberDetails || [];
      const userMember = memberDetails.find((m: { userId: string; role: string }) => m.userId === userId);
      const isAdmin = userMember?.role === 'admin';

      if (!isOwner && !isAdmin) {
        return NextResponse.json(
          { error: 'Only workspace owners and admins can initialize brand setup' },
          { status: 403 }
        );
      }
    } else {
      // For internal calls, get the workspace owner as userId
      const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
      const workspaceDoc = await workspaceRef.get();
      if (workspaceDoc.exists) {
        userId = workspaceDoc.data()?.ownerId;
      }
    }

    // Get website from brand DNA
    const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
    const brandDnaDoc = await brandDnaRef.get();
    
    if (!brandDnaDoc.exists) {
      return NextResponse.json(
        { error: 'Brand DNA not found' },
        { status: 404 }
      );
    }

    const brandDna = brandDnaDoc.data();
    const website = brandDna?.brandIdentity?.website;

    if (!website) {
      return NextResponse.json(
        { error: 'Website not found in brand DNA' },
        { status: 400 }
      );
    }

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

    console.log(`🚀 Brand setup initialization for workspace ${workspaceId}: ${normalizedWebsite}`);

    const startTime = Date.now();
    
    // Run brand extraction and website mapping in parallel
    const [extractedBranding, mappedPages] = await Promise.all([
      extractQuickBrandingFromWebsite(normalizedWebsite),
      mapWebsitePages(normalizedWebsite, workspaceId)
    ]);
    
    const duration = Date.now() - startTime;
    
    console.log(`[Brand Setup] Extraction completed in ${(duration / 1000).toFixed(2)}s`);
    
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
    if (extractedBranding.logo && userId) {
      console.log('[Brand Setup] Saving logo to media library...');
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:395',message:'BEFORE saveLogoToMediaLibrary',data:{originalLogoUrl:extractedBranding.logo,workspaceId,userId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
      // #endregion
      const savedLogoUrl = await saveLogoToMediaLibrary(
        extractedBranding.logo,
        workspaceId,
        userId
      );
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:403',message:'AFTER saveLogoToMediaLibrary',data:{savedLogoUrl,originalLogoUrl:extractedBranding.logo,savedSuccessfully:!!savedLogoUrl},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
      // #endregion
      
      if (savedLogoUrl) {
        extractedBranding.logo = savedLogoUrl;
        console.log('[Brand Setup] Logo URL updated to media library URL');
      }
    }

    // Restructure data to match ExtractedBrandData interface
    const { brandName, tagline, ...brandingOnly } = extractedBranding;
    
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:410',message:'BEFORE cleaning branding data',data:{extractedBrandingLogo:extractedBranding.logo,brandingOnlyLogo:brandingOnly.logo,brandName,tagline},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
    // #endregion
    
    // Clean up brandingOnly to remove undefined values
    const cleanBrandingOnly: Record<string, unknown> = {};
    if (brandingOnly.logo) cleanBrandingOnly.logo = brandingOnly.logo;
    if (brandingOnly.colors) cleanBrandingOnly.colors = brandingOnly.colors;
    if (brandingOnly.typography) cleanBrandingOnly.typography = brandingOnly.typography;
    
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:420',message:'AFTER cleaning branding data',data:{cleanBrandingOnlyLogo:cleanBrandingOnly.logo,cleanBrandingKeys:Object.keys(cleanBrandingOnly)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
    // #endregion
    
    // Only include brandData if we have at least one field
    const brandData = (brandName || tagline) ? {
      ...(brandName ? { brandName } : {}),
      ...(tagline ? { tagline } : {}),
    } : undefined;
    
    // Save extracted brand data to Brand DNA for later retrieval
    try {
      const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
      const updateData: Record<string, unknown> = {
        updatedAt: admin.firestore.Timestamp.now(),
      };
      
      // Save branding data if we have any (already cleaned above)
      if (cleanBrandingOnly && Object.keys(cleanBrandingOnly).length > 0) {
        updateData['brandIdentity.branding'] = cleanBrandingOnly;
      }
      
      if (brandName) {
        updateData['brandIdentity.brandName'] = brandName;
      }
      
      if (tagline) {
        updateData['brandIdentity.tagline'] = tagline;
      }
      
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:449',message:'BEFORE saving to Brand DNA',data:{updateDataKeys:Object.keys(updateData),brandingInUpdate:updateData['brandIdentity.branding'],hasLogoInUpdate:!!(updateData['brandIdentity.branding'] as any)?.logo},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
      // #endregion
      
      // Only save if we have data to save
      if (Object.keys(updateData).length > 1) { // More than just updatedAt
        // Use update() instead of set() for dot notation field paths
        // update() is designed to work with dot notation, set() with merge doesn't handle it properly
        await brandDnaRef.update(updateData);
        console.log('[Brand Setup] Saved extracted data to Brand DNA');
      } else {
        console.log('[Brand Setup] No data to save to Brand DNA');
      }
    } catch (error) {
      console.error('[Brand Setup] Error saving to Brand DNA:', error);
      // Continue anyway - client can still use the returned data
    }
    
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'route.ts:466',message:'FINAL RESPONSE DATA',data:{cleanBrandingOnlyLogo:cleanBrandingOnly.logo,brandDataIncluded:!!brandData,responseStructure:JSON.stringify({branding:cleanBrandingOnly,brandData})},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
    // #endregion
    
    return NextResponse.json({
      success: true,
      data: {
        branding: cleanBrandingOnly, // logo, colors, typography (cleaned, no undefined values)
        ...(brandData ? { brandData } : {}),
      },
      mappedPages, // Return mapped pages for client to store in local storage
      extractionTime: duration,
    });
  } catch (error) {
    console.error('[Brand Setup] Error:', error);
    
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

