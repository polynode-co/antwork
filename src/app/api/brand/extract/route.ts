import { NextRequest, NextResponse } from 'next/server';
import { VertexAI } from '@google-cloud/vertexai';
import { adminAuth } from '@/lib/firebase-admin';
import { getConfig } from '@/lib/config';

const config = getConfig();
const PROJECT_ID = config.projectId;
const LOCATION = config.location;

// Initialize Vertex AI
const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: LOCATION,
});

interface ExtractedBrandInfo {
  brandName?: string;
  tagline?: string;
  mission?: string;
  vision?: string;
  values?: string;
  targetAudience?: string;
  logoUrl?: string;
  mediaUrls?: string[];
  industry?: string;
  description?: string;
}

/**
 * Convert relative URL to absolute URL
 */
function toAbsoluteUrl(url: string, baseUrl: string): string {
  if (!url) return '';
  
  // If already absolute, return as is
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  
  // If protocol-relative, add https
  if (url.startsWith('//')) {
    try {
      const baseUrlObj = new URL(baseUrl);
      return `${baseUrlObj.protocol}${url}`;
    } catch {
      return `https:${url}`;
    }
  }
  
  // Convert relative to absolute
  try {
    return new URL(url, baseUrl).toString();
  } catch {
    // If baseUrl is invalid, try to construct it
    if (!baseUrl.startsWith('http://') && !baseUrl.startsWith('https://')) {
      baseUrl = `https://${baseUrl}`;
    }
    try {
      return new URL(url, baseUrl).toString();
    } catch {
      return url; // Return original if conversion fails
    }
  }
}

/**
 * Fetch website content
 */
async function fetchWebsiteContent(url: string): Promise<string> {
  try {
    // Ensure URL has protocol
    let fullUrl = url;
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      fullUrl = `https://${url}`;
    }

    const response = await fetch(fullUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
      },
      // Add timeout
      signal: AbortSignal.timeout(10000), // 10 second timeout
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const html = await response.text();
    return html;
  } catch (error) {
    console.error('Error fetching website:', error);
    throw error;
  }
}

/**
 * Extract JSON from text, handling various formats Gemini might return
 * This function uses multiple strategies to handle malformed JSON from AI responses
 */
function extractJSONFromText(text: string): ExtractedBrandInfo | null {
  if (!text) return null;

  let jsonText = text.trim();

  // Remove any leading/trailing text before/after JSON
  // Find the first { and last }
  const firstBrace = jsonText.indexOf('{');
  const lastBrace = jsonText.lastIndexOf('}');
  
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    jsonText = jsonText.substring(firstBrace, lastBrace + 1);
  }

  // Remove markdown code blocks
  jsonText = jsonText.replace(/^```(?:json)?\n?/gm, '').replace(/\n?```$/gm, '').trim();

  // Strategy 1: Try direct parse
  try {
    return JSON.parse(jsonText) as ExtractedBrandInfo;
  } catch {
    console.log('[JSON Extraction] Direct parse failed, attempting fixes...');
  }

  // Strategy 2: Try to fix common JSON issues
  try {
    let fixedText = jsonText;
    
    // Fix trailing commas
    fixedText = fixedText.replace(/,\s*}/g, '}').replace(/,\s*]/g, ']');
    
    // Try to fix unterminated strings by finding string values and fixing newlines
    // This is tricky - we'll use a state machine approach for complex cases
    fixedText = fixedText.replace(/("(?:[^"\\]|\\.)*")/g, (match) => {
      // Already properly escaped, return as is
      return match;
    });
    
    // Fix unescaped newlines and quotes in string values (simple case)
    fixedText = fixedText.replace(/: "([^"]*)\n([^"]*)"/g, ': "$1\\n$2"');
    
    // Fix unescaped quotes in strings
    fixedText = fixedText.replace(/: "([^"]*)"([^,}\]]*)"([^,}\]]*)"/g, ': "$1\\"$2\\"$3"');
    
    return JSON.parse(fixedText) as ExtractedBrandInfo;
  } catch {
    console.log('[JSON Extraction] Fixed parse also failed, trying field-by-field extraction...');
  }

  // Strategy 3: Field-by-field extraction using regex (fallback)
  const fallback: ExtractedBrandInfo = {};
  
  // Helper to extract string value, handling multiline
  const extractStringValue = (fieldName: string, text: string): string | undefined => {
    // Try simple single-line match first
    const simpleMatch = text.match(new RegExp(`"${fieldName}"\\s*:\\s*"([^"]*)"`, 's'));
    if (simpleMatch) {
      return simpleMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
    
    // Try multiline match - find the field and extract until next field or closing brace
    const fieldRegex = new RegExp(`"${fieldName}"\\s*:\\s*"([\\s\\S]*?)"(?:\\s*[,}])`, 'm');
    const multilineMatch = text.match(fieldRegex);
    if (multilineMatch) {
      return multilineMatch[1]
        .replace(/\\n/g, '\n')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\')
        .replace(/\n+/g, ' ')
        .trim();
    }
    
    return undefined;
  };

  fallback.brandName = extractStringValue('brandName', jsonText);
  fallback.tagline = extractStringValue('tagline', jsonText);
  fallback.mission = extractStringValue('mission', jsonText);
  fallback.vision = extractStringValue('vision', jsonText);
  fallback.values = extractStringValue('values', jsonText);
  fallback.targetAudience = extractStringValue('targetAudience', jsonText);
  fallback.logoUrl = extractStringValue('logoUrl', jsonText);
  fallback.industry = extractStringValue('industry', jsonText);
  fallback.description = extractStringValue('description', jsonText);
  
  // Extract mediaUrls array
  const mediaUrlsMatch = jsonText.match(/"mediaUrls"\s*:\s*\[([\s\S]*?)\]/);
  if (mediaUrlsMatch) {
    const arrayContent = mediaUrlsMatch[1];
    const urlMatches = arrayContent.match(/"([^"]+)"/g);
    fallback.mediaUrls = urlMatches ? urlMatches.map(u => u.replace(/"/g, '')) : [];
  }

  // Return fallback even if some fields are missing
  return fallback;
}

/**
 * Extract brand information from website HTML using Gemini
 */
async function extractBrandInfoFromHTML(html: string, url: string): Promise<ExtractedBrandInfo> {
  const model = vertexAI.getGenerativeModel({
    model: 'gemini-2.5-flash',
  });

  // Limit HTML size to avoid token limits (keep first 50KB)
  const truncatedHTML = html.substring(0, 50000);

  const prompt = `You are a brand intelligence expert. Extract brand information from the following website HTML. Focus on key brand elements visible on the homepage or main pages.

Website URL: ${url}

HTML Content (first 50KB):
${truncatedHTML}

Extract the following information and return ONLY a valid JSON object with these exact keys (use empty strings if not found):
{
  "brandName": "Company or brand name",
  "tagline": "Brand tagline or slogan",
  "mission": "Mission statement (2-3 sentences)",
  "vision": "Vision statement (2-3 sentences)",
  "values": "Core values (comma-separated list or brief description)",
  "targetAudience": "Target audience description",
  "logoUrl": "Full URL to the brand logo image",
  "mediaUrls": ["URL1", "URL2"] - Array of brand-related images (hero images, product images, etc. - max 5),
  "industry": "Industry sector - MUST be one of these exact values: Technology, Healthcare, Finance, E-commerce, SaaS, Education, Real Estate, Fashion, Food & Beverage, Travel, Entertainment, Professional Services, Manufacturing, Marketing & Advertising, Non-profit, or Other",
  "description": "Brief brand description (2-3 sentences)"
}

Important:
- Extract ONLY information that is explicitly stated on the website
- For logoUrl, find the main logo image (usually in header/navbar, look for <img> tags with "logo" in src/alt, or meta tags)
- For mediaUrls, find high-quality brand images (hero sections, product images - avoid tiny icons)
- Ensure logoUrl and mediaUrls are absolute URLs (include https://)
- If information is not found, use empty string for strings, empty array for arrays
- Return ONLY the JSON object, no markdown, no explanations, no code blocks
- Ensure all string values are properly escaped (use \\n for newlines, \\" for quotes within strings)
- Do not include any text before or after the JSON object`;

  try {
    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.3, // Lower temperature for more accurate extraction
        maxOutputTokens: 2048,
        topP: 0.95,
      },
    });

    const response = result.response;
    const generatedText = response.candidates?.[0]?.content?.parts?.[0]?.text || '';

    if (!generatedText) {
      throw new Error('No content generated from Gemini');
    }

    console.log('[Brand Extraction] Gemini raw response length:', generatedText.length);
    console.log('[Brand Extraction] Gemini response preview:', generatedText.substring(0, 500));

    // Extract JSON from response using robust extraction
    let extractedInfo = extractJSONFromText(generatedText);

    // If extraction failed, return empty structure instead of throwing
    if (!extractedInfo) {
      console.warn('[Brand Extraction] Failed to extract JSON, returning empty structure');
      extractedInfo = {
        brandName: '',
        tagline: '',
        mission: '',
        vision: '',
        values: '',
        targetAudience: '',
        logoUrl: '',
        mediaUrls: [],
        industry: '',
        description: '',
      };
    }

    console.log('[Brand Extraction] Successfully extracted brand info:', {
      hasBrandName: !!extractedInfo.brandName,
      hasLogo: !!extractedInfo.logoUrl,
      mediaCount: extractedInfo.mediaUrls?.length || 0,
    });

    // Ensure base URL has protocol
    let baseUrl = url;
    if (!baseUrl.startsWith('http://') && !baseUrl.startsWith('https://')) {
      baseUrl = `https://${baseUrl}`;
    }

    // Convert relative URLs to absolute
    const logoUrl = extractedInfo.logoUrl?.trim();
    const absoluteLogoUrl = logoUrl ? toAbsoluteUrl(logoUrl, baseUrl) : '';

    const mediaUrls = Array.isArray(extractedInfo.mediaUrls) 
      ? extractedInfo.mediaUrls
          .filter((url): url is string => typeof url === 'string' && url.length > 0)
          .map(url => toAbsoluteUrl(url, baseUrl))
          .slice(0, 5)
      : [];

    // Validate and clean the extracted data
    // Normalize industry to match exact option
    const { normalizeIndustry } = await import('@/lib/industry-mapper');
    const normalizedIndustry = normalizeIndustry(extractedInfo.industry);
    
    return {
      brandName: extractedInfo.brandName?.trim() || '',
      tagline: extractedInfo.tagline?.trim() || '',
      mission: extractedInfo.mission?.trim() || '',
      vision: extractedInfo.vision?.trim() || '',
      values: extractedInfo.values?.trim() || '',
      targetAudience: extractedInfo.targetAudience?.trim() || '',
      logoUrl: absoluteLogoUrl,
      mediaUrls,
      industry: normalizedIndustry,
      description: extractedInfo.description?.trim() || '',
    };
  } catch (error) {
    console.error('Error extracting brand info:', error);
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

    // Fetch website content
    const html = await fetchWebsiteContent(website);

    // Extract brand information using Gemini
    const extractedInfo = await extractBrandInfoFromHTML(html, website);

    console.log('✅ Brand information extracted:', {
      brandName: extractedInfo.brandName,
      hasLogo: !!extractedInfo.logoUrl,
      mediaCount: extractedInfo.mediaUrls?.length || 0,
    });

    return NextResponse.json({
      success: true,
      data: extractedInfo,
    });
  } catch (error) {
    console.error('Error extracting brand information:', error);
    
    // Provide user-friendly error messages
    if (error instanceof Error) {
      if (error.message.includes('fetch failed') || error.message.includes('timeout')) {
        return NextResponse.json(
          { error: 'Failed to access website. Please check the URL and try again.' },
          { status: 400 }
        );
      }
      if (error.message.includes('JSON')) {
        return NextResponse.json(
          { error: 'Failed to parse website content. The website may not be accessible or may require authentication.' },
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
