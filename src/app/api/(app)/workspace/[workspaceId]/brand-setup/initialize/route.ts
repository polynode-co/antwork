import { NextRequest, NextResponse } from 'next/server';
import { adminAuth } from '@/lib/firebase-admin';
import { 
  getFirecrawl, 
  withTimeout, 
  withRetry,
  normalizeUrl,
  handleExtractionError,
  isInsufficientCreditsError
} from '@/app/api/(app)/ai/brand/extract/shared';
import { initializeAdmin, adminDb, admin } from '@/lib/firebase-admin';

interface QuickBrandingInfo {
  logo?: string;
  images?: {
    logo?: string;
    favicon?: string;
    ogImage?: string;
  };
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
}

/**
 * Check if logo URL is a valid brand logo (not a social media logo)
 * More permissive - accepts any logo that isn't from social media sites or named after social platforms
 */
function isValidBrandLogo(logoUrl: string | undefined): boolean {
  if (!logoUrl) {
    console.log('[Brand Setup] Logo validation: no URL provided');
    return false;
  }
  
  // List of social media keywords to exclude (check both hostname and filename)
  const socialKeywords = [
    'facebook', 'twitter', 'x-logo', 'linkedin', 'instagram',
    'youtube', 'tiktok', 'pinterest', 'reddit', 'threads',
    'snapchat', 'discord', 'whatsapp', 'telegram', 'wechat'
  ];
  
  try {
    const logoUrl_lower = logoUrl.toLowerCase();
    const urlObj = new URL(logoUrl);
    const logoHostname = urlObj.hostname.toLowerCase();
    const logoPath = urlObj.pathname.toLowerCase();
    
    console.log('[Brand Setup] Validating logo:', { url: logoUrl, hostname: logoHostname, path: logoPath });
    
    // Check if it's a social media logo (in hostname, path, or filename)
    const isSocialMediaLogo = socialKeywords.some(keyword => {
      // Check hostname
      if (logoHostname.includes(keyword)) return true;
      
      // Check if filename contains social media keyword
      // e.g., "linkedin-logo.svg", "facebook-icon.png", "twitter.svg"
      const filename = logoPath.split('/').pop() || '';
      if (filename.includes(keyword)) return true;
      
      // Check full path
      if (logoPath.includes(keyword)) return true;
      
      return false;
    });
    
    if (isSocialMediaLogo) {
      console.log('[Brand Setup] Rejected - social media logo detected:', logoUrl);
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

    // Get the public URL (bucket should be publicly accessible via Storage rules)
    // Don't call makePublic() if uniform bucket-level access is enabled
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
async function mapWebsitePages(url: string): Promise<Array<{url: string; title?: string; description?: string}>> {
  const firecrawl = getFirecrawl();
  
  try {
    console.log('[Brand Setup] Mapping website pages:', url);
    
    const mapResult = await withTimeout(
      firecrawl.map(url, {
        includeSubdomains: false,
        limit: 100,
      }).then(result => ({
        links: result.links?.map(link => typeof link === 'string' ? link : link.url || '') || []
      })),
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
 * Check if error is a DNS resolution error
 */
function isDnsResolutionError(error: unknown): boolean {
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    return message.includes('dns resolution failed') || 
           message.includes('getaddrinfo') ||
           message.includes('enotfound');
  }
  return false;
}

/**
 * Get alternate URL formats (with/without www.) for DNS fallback
 */
function getAlternateUrl(url: string): string | null {
  try {
    const urlObj = new URL(url);
    const hostname = urlObj.hostname;
    
    // If hostname starts with www., try without it
    if (hostname.startsWith('www.')) {
      const withoutWww = hostname.substring(4);
      return `${urlObj.protocol}//${withoutWww}${urlObj.pathname}${urlObj.search}${urlObj.hash}`;
    }
    
    // If hostname doesn't have www., try with it
    const withWww = `www.${hostname}`;
    return `${urlObj.protocol}//${withWww}${urlObj.pathname}${urlObj.search}${urlObj.hash}`;
  } catch {
    return null;
  }
}

/**
 * Extract branding information from website using Firecrawl
 */
async function extractQuickBrandingFromWebsite(url: string): Promise<QuickBrandingInfo> {
  const firecrawl = getFirecrawl();
  
  console.log('[Brand Setup] Scraping website:', url);
  
  
  try {
    const scrapeResult = await withRetry(
      async () => {
        return await withTimeout(
          firecrawl.scrape(url, {
            formats: ['branding'],
          }) as Promise<{ branding?: QuickBrandingInfo }>,
          30000,
          'Firecrawl scrape timeout'
        );
      },
      {
        maxRetries: 1,
        operation: 'quick-branding-scrape'
      }
    );
    
    
    if (!scrapeResult?.branding) {
      console.warn('[Brand Setup] No branding data returned from scrape');
      return {
        logo: undefined,
        colors: undefined,
        brandName: undefined,
      };
    }

    const branding = scrapeResult.branding;
    
    // Extract logo URL - Firecrawl may return it in branding.logo OR branding.images.logo
    let logoUrl = branding.logo || branding.images?.logo;
    
    if (logoUrl) {
      const isValid = isValidBrandLogo(logoUrl);
      if (!isValid) {
        console.log('[Brand Setup] Logo URL rejected:', logoUrl);
        logoUrl = undefined;
      } else {
        console.log('[Brand Setup] Logo URL accepted:', logoUrl);
      }
    } else {
      console.log('[Brand Setup] No logo found in branding data');
    }
    
    // Normalize logo to top-level property
    branding.logo = logoUrl;
    
    // Extract typography if available
    const typography = branding.typography;
    console.log('[Brand Setup] Typography data:', typography);
    
    
    return {
      logo: branding.logo,
      colors: branding.colors,
      typography: typography,
      brandName: branding.brandName,
    };
  } catch (error: unknown) {
    console.error('[Brand Setup] Extraction error:', error);
    
    
    // If DNS resolution failed, try alternate URL format (with/without www.)
    if (isDnsResolutionError(error)) {
      const alternateUrl = getAlternateUrl(url);
      if (alternateUrl && alternateUrl !== url) {
        console.log('[Brand Setup] DNS resolution failed, trying alternate URL:', alternateUrl);
        
        try {
          const alternateScrapeResult = await withRetry(
            async () => {
              return await withTimeout(
                firecrawl.scrape(alternateUrl, {
                  formats: ['branding'],
                }) as Promise<{ branding?: QuickBrandingInfo }>,
                30000,
                'Firecrawl scrape timeout'
              );
            },
            {
              maxRetries: 1,
              operation: 'alternate-url-scrape'
            }
          );
          
          
          if (alternateScrapeResult?.branding) {
            const branding = alternateScrapeResult.branding;
            
            // Extract logo URL from alternate scrape - check both locations
            let logoUrl = branding.logo || branding.images?.logo;
            if (logoUrl) {
              const isValid = isValidBrandLogo(logoUrl);
              if (!isValid) {
                console.log('[Brand Setup] Logo URL rejected from alternate URL:', logoUrl);
                logoUrl = undefined;
              } else {
                console.log('[Brand Setup] Logo URL accepted from alternate URL:', logoUrl);
              }
            }
            
            return {
              logo: logoUrl,
              colors: branding.colors,
              typography: branding.typography,
              brandName: branding.brandName,
            };
          }
        } catch (alternateError) {
          console.error('[Brand Setup] Alternate URL also failed:', alternateError);
        }
      }
    }
    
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
      mapWebsitePages(normalizedWebsite)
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
      const savedLogoUrl = await saveLogoToMediaLibrary(
        extractedBranding.logo,
        workspaceId,
        userId
      );
      
      if (savedLogoUrl) {
        extractedBranding.logo = savedLogoUrl;
        console.log('[Brand Setup] Logo URL updated to media library URL');
      }
    }

    // Restructure data to match ExtractedBrandData interface
    const { brandName, ...brandingOnly } = extractedBranding;
    
    
    // Clean up brandingOnly to remove undefined values
    const cleanBrandingOnly: Record<string, unknown> = {};
    if (brandingOnly.logo) cleanBrandingOnly.logo = brandingOnly.logo;
    if (brandingOnly.colors) cleanBrandingOnly.colors = brandingOnly.colors;
    if (brandingOnly.typography) cleanBrandingOnly.typography = brandingOnly.typography;
    
    
    // Only include brandData if we have brandName
    const brandData = brandName ? {
      brandName: brandName,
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
    
    // Save mapped pages to url_maps collection
    let selectedUrls: string[] = [];
    if (mappedPages.length > 0) {
      try {
        const urlMapsRef = adminDb.collection('url_maps').doc(workspaceId);
        const existingUrlMaps = await urlMapsRef.get();
        const now = admin.firestore.Timestamp.now().toDate();
        
        // Clean mappedPages to remove undefined values (Firestore Admin SDK doesn't accept them)
        const cleanedPages = mappedPages.map(page => {
          const cleaned: { url: string; title?: string; description?: string } = { url: page.url };
          if (page.title !== undefined && page.title !== null) {
            cleaned.title = page.title;
          }
          if (page.description !== undefined && page.description !== null) {
            cleaned.description = page.description;
          }
          return cleaned;
        });
        
        // Automatically select URLs using AI if we have pages and no existing selection
        const existingSelectedPages = existingUrlMaps.data()?.selectedPages || [];
        if (cleanedPages.length > 0 && existingSelectedPages.length === 0) {
          // Run AI selection in background (non-blocking)
          console.log(`[Brand Setup] Triggering background AI selection for ${cleanedPages.length} discovered pages`);
          
          // Prepare URLs with metadata for AI analysis
          const urlsWithMetadata = cleanedPages.map(page => ({
            url: page.url,
            title: page.title,
            description: page.description,
          }));
          
          // Call AI selection endpoint in background (don't await)
          const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
          const internalSecret = process.env.INTERNAL_API_SECRET;
          
          // Build auth header - prefer internal secret, fallback to user token
          const authToken = isInternalCall && internalSecret 
            ? undefined // Internal calls use x-internal-secret header
            : authHeader?.replace('Bearer ', '');
          
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
          };
          
          if (internalSecret) {
            headers['x-internal-secret'] = internalSecret;
          }
          if (authToken) {
            headers['Authorization'] = `Bearer ${authToken}`;
          }
          
          // Fire and forget - don't block brand extraction
          fetch(`${baseUrl}/api/workspace/${workspaceId}/datastore/ai-select-and-create`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              urls: urlsWithMetadata,
              maxUrls: 20,
              scrapeContent: false, // Don't scrape content during initialization for speed
              skipDatastoreCreation: true, // Only select URLs, don't create datastore yet (that happens later)
            }),
          })
            .then(async (response) => {
              if (response.ok) {
                const aiResult = await response.json();
                const aiSelectedUrls = aiResult.selectedUrls || [];
                console.log(`[Brand Setup] Background AI selected ${aiSelectedUrls.length} URLs`);
                
                // Save selected pages to Brand DNA
                if (aiSelectedUrls.length > 0) {
                  await adminDb.collection('brand_dna').doc(workspaceId).update({
                    'brandIdentity.selectedPages': aiSelectedUrls,
                    'brandIdentity.pageSelectionReason': aiResult.selectionDetails?.selected?.[0]?.reason || 'AI-selected pages for social media content',
                    updatedAt: admin.firestore.Timestamp.now(),
                  });
                }
              } else {
                const errorText = await response.text();
                console.warn('[Brand Setup] Background AI selection failed:', errorText);
              }
            })
            .catch((aiError) => {
              console.error('[Brand Setup] Error during background AI selection:', aiError);
              // Continue without AI selection - user can select manually later
            });
          
          // Don't wait for AI selection - continue immediately
          console.log('[Brand Setup] AI selection running in background, continuing...');
        } else {
          // Use existing selected pages if available
          selectedUrls = existingSelectedPages;
        }
        
        await urlMapsRef.set({
          workspaceId,
          website: normalizedWebsite,
          discoverablePages: cleanedPages,
          selectedPages: selectedUrls, // Use AI-selected URLs or existing selections
          pageStatuses: existingUrlMaps.data()?.pageStatuses || {},
          lastMappedAt: now.toISOString(),
          updatedAt: now,
          createdAt: existingUrlMaps.data()?.createdAt || now,
        }, { merge: false }); // Use merge: false to ensure all fields are set
        
        console.log(`[Brand Setup] Saved ${cleanedPages.length} discovered pages and ${selectedUrls.length} selected pages to url_maps`);
      } catch (error) {
        console.error('[Brand Setup] Error saving to url_maps:', error);
        // Continue anyway - client can still use the returned data
      }
    }
    
    
    return NextResponse.json({
      success: true,
      data: {
        branding: cleanBrandingOnly, // logo, colors, typography (cleaned, no undefined values)
        ...(brandData ? { brandData } : {}),
      },
      mappedPages, // Return mapped pages for client to store in local storage
      selectedUrls, // Return AI-selected URLs (if any)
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

