import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, getAdminDb } from '@/lib/firebase-admin';
import { vertexSearchService } from '@/services/vertex-search-service';
import { VertexAI } from '@google-cloud/vertexai';
import { getConfig } from '@/lib/config';
import { Timestamp } from 'firebase-admin/firestore';
import Firecrawl from '@mendable/firecrawl-js';

const adminDb = getAdminDb();

// Initialize Vertex AI
const config = getConfig();
const vertexAI = new VertexAI({
  project: config.projectId,
  location: config.location,
});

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

interface UrlWithMetadata {
  url: string;
  title?: string;
  description?: string;
  content?: string; // Scraped content for analysis
}

interface UrlRelevanceScore {
  url: string;
  score: number;
  reason: string;
}

/**
 * Scrape URL content for analysis
 */
async function scrapeUrlContent(url: string): Promise<string | null> {
  try {
    const firecrawl = getFirecrawl();
    const result = await firecrawl.scrape(url, {
      formats: ['markdown'],
      onlyMainContent: true,
      timeout: 15000, // 15 seconds per URL
    });

    if (result && typeof result === 'object') {
      const resultObj = result as { markdown?: string; content?: string };
      const content = resultObj.markdown || resultObj.content || '';
      // Limit content to first 2000 chars for analysis
      return content.substring(0, 2000);
    }
    return null;
  } catch (error) {
    console.warn(`[AI Select] Failed to scrape ${url}:`, error);
    return null;
  }
}

/**
 * Use Vertex AI to assess URL relevance for social media content creation
 */
async function assessUrlRelevance(
  urls: UrlWithMetadata[],
  brandContext?: string
): Promise<UrlRelevanceScore[]> {
  try {
    console.log(`[AI Select] Assessing relevance for ${urls.length} URLs using Vertex AI`);

    // Prepare URL data for analysis
    const urlsData = urls.map((item, index) => ({
      index: index + 1,
      url: item.url,
      title: item.title || 'No title',
      description: item.description || 'No description',
      hasContent: !!item.content,
      contentPreview: item.content ? item.content.substring(0, 300) : 'No content available',
    }));

    const brandContextText = brandContext 
      ? `\n\nBRAND CONTEXT:\n${brandContext}\n\nUse this brand context to assess how well each URL aligns with the brand's identity and messaging.`
      : '';

    const prompt = `You are an AI assistant helping select the best website URLs for creating on-brand social media content.

TASK: Analyze the following ${urlsData.length} URLs and score each one (0-100) based on how relevant and useful it would be for creating engaging, on-brand social media content.

CRITERIA FOR HIGH RELEVANCE (80-100):
1. **Content-Rich Pages**: Pages with detailed information about products, services, company story, or brand values
2. **About/Company Pages**: Pages that explain the brand's identity, mission, vision, or team
3. **Product/Service Pages**: Main offerings that can be promoted and explained on social media
4. **Blog/Resources**: Content that provides value, insights, or educational material
5. **Case Studies/Success Stories**: Proof points, testimonials, or customer stories
6. **Events/News**: Timely content that can drive engagement
7. **Brand-Aligned Content**: Content that matches the brand's voice, values, and messaging

CRITERIA FOR LOW RELEVANCE (0-40):
- Legal pages (privacy policy, terms of service, cookie policy)
- Generic contact forms without special offers
- Login/signup pages
- Shopping cart or checkout pages
- Search result pages
- Duplicate or very similar pages
- Overly technical documentation (API docs, developer guides)
- Pages with minimal or no meaningful content

URLS TO ANALYZE:
${JSON.stringify(urlsData, null, 2)}${brandContextText}

INSTRUCTIONS:
1. Analyze each URL's title, description, and content preview
2. Score each URL from 0-100 based on relevance for social media content creation
3. Consider how well the content aligns with brand identity (if provided)
4. Prioritize pages that provide authentic, engaging, and shareable content
5. Ensure diversity in page types (mix of about, products, content, etc.)

OUTPUT FORMAT (JSON only, no markdown):
{
  "scores": [
    {
      "url": "https://example.com/page1",
      "score": 85,
      "reason": "Detailed product page with clear value proposition and features"
    },
    {
      "url": "https://example.com/page2",
      "score": 45,
      "reason": "Generic contact page with minimal content"
    }
  ]
}

CRITICAL: Return ONLY valid JSON. Do not include any markdown formatting, code blocks, or additional text. Include ALL URLs from the input in your response.`;

    const model = vertexAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
      generationConfig: {
        temperature: 0.3, // Lower temperature for more consistent scoring
        maxOutputTokens: 8192,
        topP: 0.95,
        topK: 40,
        responseMimeType: 'application/json', // Force JSON response
      },
    });

    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
    });

    const response = result.response;
    const candidate = response.candidates?.[0];
    let generatedText = candidate?.content?.parts?.[0]?.text || '';

    if (!generatedText) {
      throw new Error('No response generated from Vertex AI');
    }

    // Clean up the response - remove markdown code blocks if present
    generatedText = generatedText.trim();
    if (generatedText.startsWith('```json')) {
      generatedText = generatedText.replace(/^```json\s*/, '').replace(/\s*```$/, '').trim();
    } else if (generatedText.startsWith('```')) {
      generatedText = generatedText.replace(/^```\s*/, '').replace(/\s*```$/, '').trim();
    }

    // Parse the JSON response
    let aiAssessment;
    try {
      aiAssessment = JSON.parse(generatedText);
    } catch (parseError) {
      console.error('[AI Select] JSON parse error:', parseError);
      console.error('[AI Select] Problematic JSON (first 1000 chars):', generatedText.substring(0, 1000));
      throw new Error(`Failed to parse AI response: ${parseError instanceof Error ? parseError.message : 'Unknown error'}`);
    }

    if (!aiAssessment.scores || !Array.isArray(aiAssessment.scores)) {
      throw new Error('Invalid response format from Vertex AI');
    }

    // Ensure all URLs are scored (fill in missing ones with default score)
    const scoredUrls = new Map<string, UrlRelevanceScore>();
    aiAssessment.scores.forEach((item: { url: string; score: number; reason: string }) => {
      scoredUrls.set(item.url, {
        url: item.url,
        score: item.score || 0,
        reason: item.reason || 'No reason provided',
      });
    });

    // Add any missing URLs with default low score
    urls.forEach(urlItem => {
      if (!scoredUrls.has(urlItem.url)) {
        scoredUrls.set(urlItem.url, {
          url: urlItem.url,
          score: 30,
          reason: 'Not analyzed by AI - default low score',
        });
      }
    });

    const scores = Array.from(scoredUrls.values());
    console.log(`[AI Select] Successfully scored ${scores.length} URLs`);

    return scores;

  } catch (error) {
    console.error('[AI Select] Error assessing URL relevance:', error);
    throw error;
  }
}

/**
 * POST /api/workspace/[workspaceId]/datastore/ai-select-and-create
 * 
 * Analyzes URLs using AI to select the most relevant ones for social media content,
 * then creates a Vertex AI datastore with the selected URLs.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params;
    
    // Verify authentication - support both user tokens and internal secret
    const authHeader = request.headers.get('Authorization');
    const internalSecret = request.headers.get('x-internal-secret');
    const isInternalCall = internalSecret === process.env.INTERNAL_API_SECRET;
    
    let userId: string;
    
    if (isInternalCall) {
      // For internal calls, get the workspace owner as userId
      const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
      const workspaceDoc = await workspaceRef.get();
      if (!workspaceDoc.exists) {
        return NextResponse.json(
          { error: 'Workspace not found' },
          { status: 404 }
        );
      }
      userId = workspaceDoc.data()?.ownerId;
      if (!userId) {
        return NextResponse.json(
          { error: 'Workspace owner not found' },
          { status: 404 }
        );
      }
    } else {
      // Verify user authentication
      if (!authHeader?.startsWith('Bearer ')) {
        return NextResponse.json(
          { error: 'Unauthorized' },
          { status: 401 }
        );
      }

      const token = authHeader.substring(7);
      let decodedToken;
      try {
        decodedToken = await adminAuth.verifyIdToken(token);
      } catch {
        return NextResponse.json(
          { error: 'Unauthorized' },
          { status: 401 }
        );
      }
      userId = decodedToken.uid;
    }

    const body = await request.json();
    const { urls, maxUrls, scrapeContent, skipDatastoreCreation } = body as { 
      urls: string[] | UrlWithMetadata[]; 
      maxUrls?: number;
      scrapeContent?: boolean;
      skipDatastoreCreation?: boolean; // If true, only select URLs without creating datastore
    };

    if (!urls || !Array.isArray(urls) || urls.length === 0) {
      return NextResponse.json(
        { error: 'urls array is required and must not be empty' },
        { status: 400 }
      );
    }

    const maxSelected = maxUrls || 20;

    // Verify workspace access
    const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
    const workspaceDoc = await workspaceRef.get();

    if (!workspaceDoc.exists) {
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 404 }
      );
    }

    const workspaceData = workspaceDoc.data();

    // Check if user has access to this workspace
    const isOwner = workspaceData?.ownerId === userId;
    const memberDetails = workspaceData?.memberDetails || [];
    const member = memberDetails.find((m: { userId: string }) => m.userId === userId);
    const isAdminOrOwner = isOwner || member?.role === 'admin';

    if (!isAdminOrOwner) {
      return NextResponse.json(
        { error: 'Access denied. Only workspace owners and admins can create datastores.' },
        { status: 403 }
      );
    }

    // Get brand context from Brand DNA if available
    let brandContext: string | undefined;
    try {
      const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
      const brandDnaDoc = await brandDnaRef.get();
      if (brandDnaDoc.exists) {
        const brandDna = brandDnaDoc.data();
        const brandIdentity = brandDna?.brandIdentity;
        if (brandIdentity) {
          brandContext = `Brand Name: ${brandIdentity.brandName || 'N/A'}\n` +
            `Brand Description: ${brandIdentity.brandDescription || 'N/A'}\n` +
            `Brand Values: ${brandIdentity.brandValues?.join(', ') || 'N/A'}\n` +
            `Target Audience: ${brandIdentity.targetAudience || 'N/A'}`;
        }
      }
    } catch (error) {
      console.warn('[AI Select] Could not fetch brand context:', error);
    }

    // Normalize URLs to UrlWithMetadata format
    const urlsWithMetadata: UrlWithMetadata[] = urls.map(url => {
      if (typeof url === 'string') {
        return { url };
      }
      return url as UrlWithMetadata;
    });

    console.log(`[AI Select] Processing ${urlsWithMetadata.length} URLs`);

    // Limit URLs to first 50 for AI analysis to avoid token limits and truncated responses
    // More than 50 URLs causes the AI response to be too large and get truncated
    const urlsForAnalysis = urlsWithMetadata.slice(0, 50);
    if (urlsWithMetadata.length > 50) {
      console.log(`[AI Select] Limiting analysis to first 50 URLs (out of ${urlsWithMetadata.length} total)`);
    }

    // Optionally scrape content for better analysis (only for URLs being analyzed)
    if (scrapeContent) {
      console.log('[AI Select] Scraping content for URLs...');
      const scrapePromises = urlsForAnalysis.map(async (item) => {
        const content = await scrapeUrlContent(item.url);
        return { ...item, content: content || undefined };
      });
      const urlsWithContent = await Promise.all(scrapePromises);
      urlsForAnalysis.splice(0, urlsForAnalysis.length, ...urlsWithContent);
    }

    // Assess URL relevance using AI (only for limited set)
    const relevanceScores = await assessUrlRelevance(urlsForAnalysis, brandContext);

    // Sort by score (highest first) and select top URLs
    const sortedScores = relevanceScores.sort((a, b) => b.score - a.score);
    const selectedUrls = sortedScores
      .slice(0, maxSelected)
      .map(item => item.url);

    console.log(`[AI Select] Selected ${selectedUrls.length} URLs (top scores: ${sortedScores.slice(0, 5).map(s => s.score).join(', ')})`);

    // If skipDatastoreCreation is true, just return selected URLs without creating datastore
    if (skipDatastoreCreation) {
      console.log(`[AI Select] Skipping datastore creation, returning ${selectedUrls.length} selected URLs`);
      
      // Prepare response with selection details
      const selectionDetails = sortedScores
        .slice(0, maxSelected)
        .map(score => ({
          url: score.url,
          score: score.score,
          reason: score.reason,
          selected: true,
        }));

      const notSelected = sortedScores
        .slice(maxSelected)
        .map(score => ({
          url: score.url,
          score: score.score,
          reason: score.reason,
          selected: false,
        }));

      return NextResponse.json({
        success: true,
        selectedUrls,
        selectionDetails: {
          selected: selectionDetails,
          notSelected: notSelected,
          totalAnalyzed: relevanceScores.length,
          totalSelected: selectedUrls.length,
        },
        summary: {
          totalUrls: urlsWithMetadata.length,
          selected: selectedUrls.length,
          averageScore: selectedUrls.length > 0 
            ? selectionDetails.reduce((sum, item) => sum + item.score, 0) / selectionDetails.length 
            : 0,
        },
      });
    }

    // Create datastore with selected URLs (normal flow)
    const firstUrl = selectedUrls[0];
    if (!firstUrl) {
      return NextResponse.json(
        { error: 'No URLs selected' },
        { status: 400 }
      );
    }

    const domain = new URL(firstUrl).hostname;

    // Create datastore with selected URLs
    console.log(`[AI Select] Creating datastore with ${selectedUrls.length} selected URLs`);
    const dataStoreId = await vertexSearchService.createDataStoreWithUrls(
      workspaceId,
      domain,
      selectedUrls
    );

    // Update workspace with search config
    const now = Timestamp.now().toDate();
    await workspaceRef.update({
      searchConfig: {
        dataStoreId,
        status: 'verification_pending',
        createdAt: now,
        updatedAt: now,
      },
      updatedAt: now,
    });

    // Initialize page statuses
    const pageStatuses: Record<string, { url: string; status: string; lastUpdated: Date }> = {};
    selectedUrls.forEach(url => {
      pageStatuses[url] = {
        url,
        status: 'pending',
        lastUpdated: new Date(),
      };
    });

    // Update url_maps
    const urlMapsRef = adminDb.collection('url_maps').doc(workspaceId);
    await urlMapsRef.set({
      workspaceId,
      website: `https://${domain}`,
      selectedPages: selectedUrls,
      pageStatuses,
      updatedAt: Timestamp.now().toDate(),
    }, { merge: true });

    // Prepare response with selection details
    const selectionDetails = sortedScores
      .slice(0, maxSelected)
      .map(score => ({
        url: score.url,
        score: score.score,
        reason: score.reason,
        selected: true,
      }));

    const notSelected = sortedScores
      .slice(maxSelected)
      .map(score => ({
        url: score.url,
        score: score.score,
        reason: score.reason,
        selected: false,
      }));

    return NextResponse.json({
      success: true,
      dataStoreId,
      selectedUrls,
      selectionDetails: {
        selected: selectionDetails,
        notSelected: notSelected,
        totalAnalyzed: relevanceScores.length,
        totalSelected: selectedUrls.length,
      },
      summary: {
        totalUrls: urlsWithMetadata.length,
        selected: selectedUrls.length,
        averageScore: selectedUrls.length > 0 
          ? selectionDetails.reduce((sum, item) => sum + item.score, 0) / selectionDetails.length 
          : 0,
      },
    });

  } catch (error) {
    console.error('[AI Select] Error:', error);
    return NextResponse.json(
      { 
        error: 'Failed to select URLs and create datastore',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

