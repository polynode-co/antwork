import { NextRequest, NextResponse } from 'next/server';
import { verifyIdToken } from '@/lib/firebase-admin';
import Firecrawl from '@mendable/firecrawl-js';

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

function normalizeUrl(url: string): string {
  let normalized = url.trim();
  if (!normalized.startsWith('http://') && !normalized.startsWith('https://')) {
    normalized = `https://${normalized}`;
  }
  return normalized;
}

interface MapLink {
  url: string;
  title?: string;
  description?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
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

    const { workspaceId } = params;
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
    // For onboarding, we limit to 100 results and let user select 20
    const mapResponse = await firecrawl.map(normalizedUrl, {
      limit: 100,
      timeout: 60000, // 60 seconds
    });

    console.log('[Map Website] Map response received');

    // Handle different response structures from Firecrawl
    let links: MapLink[] = [];

    if (Array.isArray(mapResponse)) {
      // Response is directly an array
      links = mapResponse.map((item: unknown) => {
        if (typeof item === 'string') {
          return { url: item };
        }
        return item as MapLink;
      });
    } else if (mapResponse && typeof mapResponse === 'object') {
      // Response is an object with links property
      const responseObj = mapResponse as { 
        links?: unknown[] | unknown; 
        data?: unknown[];
        urls?: string[];
      };
      
      if (Array.isArray(responseObj.links)) {
        links = responseObj.links.map((item: unknown) => {
          if (typeof item === 'string') {
            return { url: item };
          }
          return item as MapLink;
        });
      } else if (Array.isArray(responseObj.data)) {
        links = responseObj.data.map((item: unknown) => {
          if (typeof item === 'string') {
            return { url: item };
          }
          return item as MapLink;
        });
      } else if (Array.isArray(responseObj.urls)) {
        links = responseObj.urls.map((url: string) => ({ url }));
      }
    }

    // Ensure main URL is included
    const mainUrlIncluded = links.some(link => 
      link.url === normalizedUrl || 
      link.url === normalizedUrl + '/' ||
      normalizedUrl === link.url + '/'
    );

    if (!mainUrlIncluded) {
      links.unshift({ 
        url: normalizedUrl,
        title: 'Homepage',
        description: 'Main website page'
      });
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

    return NextResponse.json({
      success: true,
      links: validLinks,
      count: validLinks.length,
    });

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

