import { NextRequest, NextResponse } from 'next/server';
import { verifyIdToken } from '@/lib/firebase-admin';
import Firecrawl from '@mendable/firecrawl-js';
import { getVertexAIModel, TEXT_MODEL } from '@/lib/ai/shared-helpers';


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

interface IntelligentMapResponse {
  success: boolean;
  allLinks: MapLink[];
  recommendedUrls: string[];
  count: number;
  reason?: string;
}

/**
 * Intelligent Page Selection using Gemini AI
 * Analyzes URLs and selects the best pages for social media content creation
 */
async function selectBestPagesForSocialMedia(
  links: MapLink[],
  maxPages: number = 100
): Promise<{ selectedUrls: string[]; reason: string }> {
  try {
    console.log('[Intelligent Map] Using Gemini to select best pages from', links.length, 'total pages');

    // Prepare page data for AI analysis
    const pagesData = links.slice(0, 100).map((link, index) => ({
      index: index + 1,
      url: link.url,
      title: link.title || 'No title',
      description: link.description || 'No description'
    }));

    const prompt = `You are an AI assistant helping select the best website pages for social media content creation.

TASK: Analyze the following ${pagesData.length} website pages and select the TOP ${maxPages} pages that would be most useful for creating engaging social media content.

CRITERIA FOR SELECTION:
1. **Content-Rich Pages**: Pages with detailed information about products, services, or company story
2. **About/Company Pages**: Pages that explain the brand's identity
3. **Product/Service Pages**: Main offerings that can be promoted on social media
4. **Blog/Resources**: Content that provides value and can be shared
5. **Case Studies/Success Stories**: Proof points and testimonials
6. **Events/News**: Timely content that can drive engagement

PAGES TO AVOID OR DEPRIORITIZE:
- Legal pages (privacy policy, terms of service, cookie policy)
- Generic contact forms (unless they have special offers)
- Login/signup pages
- Shopping cart or checkout pages
- Search result pages
- Duplicate or very similar pages
- Overly technical documentation (API docs, developer guides)

WEBSITE PAGES:
${JSON.stringify(pagesData, null, 2)}

INSTRUCTIONS:
1. Analyze each page's URL, title, and description
2. Select the ${maxPages} most valuable pages for social media content creation
3. Prioritize pages that provide the most authentic and engaging content
4. Include the homepage if it exists
5. Ensure diversity in page types (mix of about, products, content, etc.)

OUTPUT FORMAT (JSON only, no markdown):
{
  "selectedUrls": ["url1", "url2", "url3", ...],
  "reason": "Brief explanation of why these pages were selected (2-3 sentences)"
}

CRITICAL: Return ONLY valid JSON. Do not include any markdown formatting, code blocks, or additional text.`;

    const model = getVertexAIModel(TEXT_MODEL);

    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.3, // Lower temperature for more focused selection
        maxOutputTokens: 65535, // Gemini 3 Flash supports up to 65535 output tokens
        topP: 0.95,
        topK: 40,
        responseMimeType: 'application/json', // Force JSON response
      },
      // Use MINIMAL thinking for faster responses
      // Gemini 3 Flash has thinking enabled by default at HIGH level
      thinkingConfig: {
        thinkingLevel: 'MINIMAL',
      },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const response = result.response;
    const candidate = response.candidates?.[0];
    let generatedText = candidate?.content?.parts?.[0]?.text || '';

    if (!generatedText) {
      throw new Error('No response generated from Gemini API');
    }

    console.log('[Intelligent Map] Raw Gemini response (first 500 chars):', generatedText.substring(0, 500));

    // Clean up the response - remove markdown code blocks if present
    generatedText = generatedText.trim();
    
    // Remove markdown code blocks
    if (generatedText.startsWith('```json')) {
      generatedText = generatedText.replace(/^```json\s*/, '').replace(/\s*```$/, '').trim();
    } else if (generatedText.startsWith('```')) {
      generatedText = generatedText.replace(/^```\s*/, '').replace(/\s*```$/, '').trim();
    }
    
    // If response is truncated or malformed, try to fix common issues
    if (!generatedText.endsWith('}')) {
      console.log('[Intelligent Map] Response appears truncated, attempting to fix...');
      // Find the last complete entry before truncation
      const lastCompleteQuote = generatedText.lastIndexOf('",');
      if (lastCompleteQuote > -1) {
        generatedText = generatedText.substring(0, lastCompleteQuote + 1) + '], "reason": "Auto-recovered from truncated response"}';
      } else {
        throw new Error('Response was truncated and could not be recovered');
      }
    }

    // Parse the JSON response with error handling
    let aiSelection;
    try {
      aiSelection = JSON.parse(generatedText);
    } catch (parseError) {
      console.error('[Intelligent Map] JSON parse error:', parseError);
      console.error('[Intelligent Map] Problematic JSON (first 1000 chars):', generatedText.substring(0, 1000));
      throw new Error(`Failed to parse AI response: ${parseError instanceof Error ? parseError.message : 'Unknown error'}`);
    }

    if (!aiSelection.selectedUrls || !Array.isArray(aiSelection.selectedUrls)) {
      throw new Error('Invalid response format from Gemini API');
    }

    // Ensure we don't exceed maxPages
    const selectedUrls = aiSelection.selectedUrls.slice(0, maxPages);

    console.log('[Intelligent Map] AI selected', selectedUrls.length, 'pages');
    console.log('[Intelligent Map] Reason:', aiSelection.reason);

    return {
      selectedUrls,
      reason: aiSelection.reason || 'Pages selected based on relevance for social media content'
    };

  } catch (error) {
    console.error('[Intelligent Map] Error in AI selection:', error);
    
    // Fallback to simple heuristic selection
    console.log('[Intelligent Map] Falling back to heuristic selection');
    return fallbackPageSelection(links, maxPages);
  }
}

/**
 * Fallback heuristic-based page selection if AI fails
 */
function fallbackPageSelection(links: MapLink[], maxPages: number = 100): {
  selectedUrls: string[];
  reason: string;
} {
  console.log('[Intelligent Map] Using fallback heuristic selection');

  // Keywords that indicate valuable pages
  const goodKeywords = [
    'about', 'product', 'service', 'blog', 'story', 
    'team', 'case-study', 'portfolio',
    'features', 'pricing', 'solutions', 'offerings', 'overview'
  ];

  // Keywords to avoid
  const badKeywords = [
    'privacy', 'terms', 'legal', 'cookie', 'login', 'signup',
    'cart', 'checkout', 'admin', 'api', 'docs/api', 'search'
  ];

  interface ScoredLink {
    link: MapLink;
    score: number;
  }

  // Score each page
  const scoredLinks: ScoredLink[] = links.map(link => {
    let score = 0;
    const urlLower = link.url.toLowerCase();
    const titleLower = (link.title || '').toLowerCase();
    const descLower = (link.description || '').toLowerCase();
    const combined = `${urlLower} ${titleLower} ${descLower}`;

    // Homepage gets highest priority
    if (urlLower.match(/^https?:\/\/[^/]+\/?$/)) {
      score += 100;
    }

    // Add points for good keywords
    goodKeywords.forEach(keyword => {
      if (combined.includes(keyword)) {
        score += 10;
      }
    });

    // Subtract points for bad keywords
    badKeywords.forEach(keyword => {
      if (combined.includes(keyword)) {
        score -= 50;
      }
    });

    // Prefer shorter URLs (often more important pages)
    const pathLength = urlLower.split('/').length;
    score += Math.max(0, 10 - pathLength);

    return { link, score };
  });

  // Sort by score and take top pages
  const sortedLinks = scoredLinks
    .sort((a, b) => b.score - a.score)
    .slice(0, maxPages);

  const selectedUrls = sortedLinks.map(item => item.link.url);

  return {
    selectedUrls,
    reason: 'Pages automatically selected based on relevance heuristics (homepage, about, products, services, and content pages prioritized)'
  };
}

export async function POST(
  request: NextRequest
) {
  try {
    const body = await request.json();
    const { website, internalUserId } = body;

    // Check for internal request from Cloud Tasks
    const isInternalRequest = request.headers.get('X-Internal-Request') === 'true';

    if (isInternalRequest) {
      // For internal requests, we trust the internalUserId passed in the body
      if (!internalUserId) {
        return NextResponse.json(
          { error: 'Internal request missing internalUserId' },
          { status: 401 }
        );
      }
      console.log('[Intelligent Map] Processing internal request for user:', internalUserId);
    } else {
      // Verify authentication for external requests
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
    }

    if (!website) {
      return NextResponse.json(
        { error: 'Website URL is required' },
        { status: 400 }
      );
    }

    const normalizedUrl = normalizeUrl(website);
    console.log('[Intelligent Map] Starting intelligent map for:', normalizedUrl);

    const firecrawl = getFirecrawl();

    // Step 1: Use Firecrawl map to discover all pages on the site
    console.log('[Intelligent Map] Calling Firecrawl map...');
    const mapResponse = await firecrawl.map(normalizedUrl, {
      limit: 100,
      timeout: 60000, // 60 seconds
      sitemap: 'include', // Include sitemap URLs
    });

    console.log('[Intelligent Map] Map response received');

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

    // Step 2: Try to add sitemap.xml if not already included
    try {
      const sitemapUrl = `${normalizedUrl}/sitemap.xml`;
      const sitemapIncluded = links.some(link => link.url.includes('sitemap.xml'));
      
      if (!sitemapIncluded) {
        console.log('[Intelligent Map] Adding sitemap.xml to the list');
        links.push({
          url: sitemapUrl,
          title: 'Sitemap',
          description: 'Website sitemap for search engines'
        });
      }
    } catch (error) {
      console.log('[Intelligent Map] Could not add sitemap.xml:', error);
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

    console.log('[Intelligent Map] Found', validLinks.length, 'unique pages');

    // Step 3: Use AI to intelligently select the best pages
    const { selectedUrls, reason } = await selectBestPagesForSocialMedia(validLinks, 100);

    console.log('[Intelligent Map] AI selected', selectedUrls.length, 'pages for indexing');

    const response: IntelligentMapResponse = {
      success: true,
      allLinks: validLinks,
      recommendedUrls: selectedUrls,
      count: validLinks.length,
      reason,
    };

    return NextResponse.json(response);

  } catch (error) {
    console.error('[Intelligent Map] Error:', error);
    
    const errorMessage = error instanceof Error ? error.message : 'Failed to map website intelligently';
    
    return NextResponse.json(
      { 
        error: 'Failed to map website intelligently',
        details: errorMessage 
      },
      { status: 500 }
    );
  }
}

