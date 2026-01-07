import { NextRequest, NextResponse } from 'next/server';
import { verifyIdToken, adminDb } from '@/lib/firebase-admin';
import Firecrawl from '@mendable/firecrawl-js';

interface MapLink {
  url: string;
  title?: string;
  description?: string;
}

interface MapResponse {
  success: boolean;
  links: MapLink[];
  count: number;
}

// Lazy-initialize Firecrawl client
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

// Helper function to normalize URLs
function normalizeUrl(url: string): string {
  let normalized = url.trim();
  
  // Remove trailing slash
  normalized = normalized.replace(/\/$/, '');
  
  // Add https:// if no protocol
  if (!normalized.startsWith('http://') && !normalized.startsWith('https://')) {
    normalized = `https://${normalized}`;
  }
  
  return normalized;
}

export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params;

    // Verify authentication
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Missing or invalid authorization header' },
        { status: 401 }
      );
    }

    const token = authHeader.substring(7);
    const decodedToken = await verifyIdToken(token);
    
    if (!decodedToken) {
      return NextResponse.json(
        { error: 'Invalid token' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { website } = body;

    if (!website) {
      return NextResponse.json(
        { error: 'Website URL is required' },
        { status: 400 }
      );
    }

    const normalizedUrl = normalizeUrl(website);
    console.log('[Map Website] Starting map for:', normalizedUrl);

    const firecrawl = getFirecrawl();

    // Use Firecrawl map to discover all pages on the site
    console.log('[Map Website] Calling Firecrawl map...');
    const mapResponse = await firecrawl.map(normalizedUrl, {
      limit: 5000, // Increase limit to get more pages
      timeout: 60000, // 60 seconds
      sitemap: 'include', // Include sitemap URLs
    });

    console.log('[Map Website] Map response received');

    // Handle different response structures from Firecrawl
    let links: MapLink[] = [];

    interface FirecrawlLinkItem {
      url?: string;
      title?: string;
      description?: string;
    }

    interface FirecrawlMapResponse {
      links?: FirecrawlLinkItem[] | string[];
      data?: FirecrawlLinkItem[] | string[];
    }

    if (Array.isArray(mapResponse)) {
      // If mapResponse is already an array of links
      links = mapResponse.map((item: string | FirecrawlLinkItem) => ({
        url: typeof item === 'string' ? item : item.url || '',
        title: typeof item === 'object' ? item.title : undefined,
        description: typeof item === 'object' ? item.description : undefined,
      }));
    } else if (mapResponse && typeof mapResponse === 'object') {
      // If mapResponse is an object with a links property
      const responseObj = mapResponse as FirecrawlMapResponse;
      const responseLinks = responseObj.links || responseObj.data || [];
      links = responseLinks.map((item: string | FirecrawlLinkItem) => ({
        url: typeof item === 'string' ? item : item.url || '',
        title: typeof item === 'object' ? item.title : undefined,
        description: typeof item === 'object' ? item.description : undefined,
      }));
    }

    // Ensure the main URL is included
    const mainUrlIncluded = links.some(link => {
      const linkUrl = link.url.replace(/\/$/, '');
      const normalizedMain = normalizedUrl.replace(/\/$/, '');
      return linkUrl === normalizedMain;
    });

    if (!mainUrlIncluded) {
      links.unshift({
        url: normalizedUrl,
        title: 'Home',
        description: 'Main website page'
      });
    }

    // Try to add sitemap.xml if not already included
    try {
      const sitemapUrl = `${normalizedUrl}/sitemap.xml`;
      const sitemapIncluded = links.some(link => link.url.includes('sitemap.xml'));
      
      if (!sitemapIncluded) {
        console.log('[Map Website] Adding sitemap.xml to the list');
        links.push({
          url: sitemapUrl,
          title: 'Sitemap',
          description: 'Website sitemap for search engines'
        });
      }
    } catch (error) {
      console.log('[Map Website] Could not add sitemap.xml:', error);
      // Not critical, continue without it
    }

    // Filter out invalid URLs and deduplicate
    const seenUrls = new Set<string>();
    const validLinks = links.filter(link => {
      if (!link.url || seenUrls.has(link.url)) {
        return false;
      }
      seenUrls.add(link.url);
      return true;
    });

    console.log('[Map Website] Found', validLinks.length, 'unique pages');

    // Clean the data by removing undefined/null fields (Firestore doesn't accept undefined)
    const cleanedLinks = validLinks.map(link => {
      const cleaned: MapLink = { url: link.url };
      if (link.title !== undefined && link.title !== null) {
        cleaned.title = link.title;
      }
      if (link.description !== undefined && link.description !== null) {
        cleaned.description = link.description;
      }
      return cleaned;
    });

    console.log('[Map Website] Cleaned', cleanedLinks.length, 'pages, sample:', JSON.stringify(cleanedLinks.slice(0, 3)));

    // Save discovered pages to url_maps collection (separate from brand_dna)
    try {
      const urlMapsRef = adminDb.collection('url_maps').doc(workspaceId);
      
      console.log('[Map Website] Saving', cleanedLinks.length, 'pages to url_maps collection');
      
      // Get existing data to preserve selectedPages
      const existingDoc = await urlMapsRef.get();
      const existingData = existingDoc.data();
      
      const urlMapsData = {
        workspaceId,
        website: normalizedUrl,
        discoverablePages: cleanedLinks,
        selectedPages: existingData?.selectedPages || [], // Preserve existing selections
        lastMappedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdAt: existingData?.createdAt || new Date().toISOString(),
      };
      
      await urlMapsRef.set(urlMapsData);
      
      console.log('[Map Website] Successfully saved', cleanedLinks.length, 'pages to url_maps collection');
    } catch (saveError) {
      console.error('[Map Website] Failed to save to url_maps:', saveError);
      return NextResponse.json(
        { error: 'Failed to save discovered pages' },
        { status: 500 }
      );
    }

    const response: MapResponse = {
      success: true,
      links: cleanedLinks,
      count: cleanedLinks.length,
    };

    return NextResponse.json(response);

  } catch (error) {
    console.error('[Map Website] Error:', error);
    
    const errorMessage = error instanceof Error ? error.message : 'Failed to map website';
    
    return NextResponse.json(
      { 
        error: 'Failed to map website',
        details: errorMessage 
      },
      { status: 500 }
    );
  }
}

