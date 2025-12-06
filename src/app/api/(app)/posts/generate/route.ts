import { NextRequest, NextResponse } from 'next/server';
import { VertexAI } from '@google-cloud/vertexai';
import { getAdminDb, admin, initializeAdmin } from '@/lib/firebase-admin';
import { BrandDNA, KnowledgeBase, ProductService, CaseStudy, BusinessMetric, RecentNews, ContentAsset } from '@/types/database';
import { retryWithBackoff } from '@/lib/utils/retry';

const adminDb = getAdminDb();

/**
 * Retrieve relevant knowledge base items using semantic RAG based on post context
 */
async function retrieveRelevantKnowledgeBase(
  workspaceId: string,
  context: {
    theme?: string;
    primaryPurpose?: string;
    contentTheme?: string;
    campaignDescription?: string;
  }
): Promise<{
  products: ProductService[];
  caseStudies: CaseStudy[];
  metrics: BusinessMetric[];
  recentNews: RecentNews[];
  contentAssets: ContentAsset[];
}> {
  // Load knowledge base from separate collection
  const adminDb = getAdminDb();
  let knowledgeBase: KnowledgeBase | null = null;
  
  try {
    const kbDoc = await adminDb
      .collection('knowledge_base')
      .doc(workspaceId)
      .get();
    
    if (kbDoc.exists) {
      knowledgeBase = kbDoc.data() as KnowledgeBase;
    }
  } catch (error) {
    console.warn('[Post Generation] Failed to load knowledge base:', error);
  }

  if (!knowledgeBase) {
    return {
      products: [],
      caseStudies: [],
      metrics: [],
      recentNews: [],
      contentAssets: [],
    };
  }

  // If no knowledge base data exists, return empty
  const hasKnowledgeBase = 
    (knowledgeBase.products && knowledgeBase.products.length > 0) ||
    (knowledgeBase.caseStudies && knowledgeBase.caseStudies.length > 0) ||
    (knowledgeBase.metrics && knowledgeBase.metrics.length > 0) ||
    (knowledgeBase.recentNews && knowledgeBase.recentNews.length > 0) ||
    (knowledgeBase.contentAssets && knowledgeBase.contentAssets.length > 0);

  if (!hasKnowledgeBase) {
    return {
      products: knowledgeBase.products || [],
      caseStudies: knowledgeBase.caseStudies || [],
      metrics: knowledgeBase.metrics || [],
      recentNews: knowledgeBase.recentNews || [],
      contentAssets: knowledgeBase.contentAssets || [],
    };
  }

  // Build context string for semantic matching
  const contextString = [
    context.theme && `Theme: ${context.theme}`,
    context.primaryPurpose && `Purpose: ${context.primaryPurpose}`,
    context.contentTheme && `Content Theme: ${context.contentTheme}`,
    context.campaignDescription && `Campaign: ${context.campaignDescription}`,
  ].filter(Boolean).join(', ');

  // If no specific context provided, return all knowledge base data
  if (!contextString) {
    return {
      products: knowledgeBase.products || [],
      caseStudies: knowledgeBase.caseStudies || [],
      metrics: knowledgeBase.metrics || [],
      recentNews: knowledgeBase.recentNews || [],
      contentAssets: knowledgeBase.contentAssets || [],
    };
  }

  try {
    const model = vertexAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
    });

    // Prepare all knowledge base items for semantic matching
    const allItems = {
      products: (knowledgeBase.products || []).map((p, idx) => ({
        index: idx,
        text: `${p.name}: ${p.description} ${Array.isArray(p.keyFeatures) ? p.keyFeatures.join(', ') : ''} ${Array.isArray(p.benefits) ? p.benefits.join(', ') : ''}`,
        item: p,
      })),
      caseStudies: (knowledgeBase.caseStudies || []).map((cs, idx) => ({
        index: idx,
        text: `${cs.customerName} (${cs.industry}): ${cs.problem} ${cs.solution} ${cs.results}`,
        item: cs,
      })),
      metrics: (knowledgeBase.metrics || []).map((m, idx) => ({
        index: idx,
        text: m.description,
        item: m,
      })),
      recentNews: (knowledgeBase.recentNews || []).map((n, idx) => ({
        index: idx,
        text: `${n.headline}: ${n.details}`,
        item: n,
      })),
      contentAssets: (knowledgeBase.contentAssets || []).map((a, idx) => ({
        index: idx,
        text: `${a.title}: ${a.summary}`,
        item: a,
      })),
    };

    // Build prompt for semantic retrieval
    const retrievalPrompt = `You are a semantic search system. Given the post context and available knowledge base items, select the MOST RELEVANT items that would help create grounded, accurate content.

POST CONTEXT:
${contextString}

AVAILABLE KNOWLEDGE BASE ITEMS:

PRODUCTS/SERVICES:
${allItems.products.map((p, idx) => `${idx}: ${p.text}`).join('\n') || 'None'}

CUSTOMER SUCCESS STORIES:
${allItems.caseStudies.map((cs, idx) => `${idx}: ${cs.text}`).join('\n') || 'None'}

METRICS:
${allItems.metrics.map((m, idx) => `${idx}: ${m.text}`).join('\n') || 'None'}

RECENT NEWS:
${allItems.recentNews.map((n, idx) => `${idx}: ${n.text}`).join('\n') || 'None'}

CONTENT ASSETS:
${allItems.contentAssets.map((a, idx) => `${idx}: ${a.text}`).join('\n') || 'None'}

Select the MOST RELEVANT items that directly relate to the post context. Prioritize:
- Items that match the theme/purpose
- Items that provide concrete examples or proof points
- Items that are recent or timely
- Items that would make the post more credible and grounded

CRITICAL: Return ONLY valid JSON with no extra text, comments, or markdown. Use this exact format:
{
  "products": [0, 2],
  "caseStudies": [1],
  "metrics": [0],
  "recentNews": [0, 1],
  "contentAssets": []
}

If no items are relevant, return empty arrays. Ensure all strings are properly quoted and all brackets/braces are closed.`;

    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts: [{ text: retrievalPrompt }]
      }],
      generationConfig: {
        temperature: 0.1, // Low temperature for consistent retrieval
        maxOutputTokens: 2048, // Increased to prevent truncation
        topP: 0.95,
        topK: 40,
        responseMimeType: 'application/json', // Force JSON response format
      },
    });

    const response = result.response;
    const generatedText = response.candidates?.[0]?.content?.parts?.[0]?.text || '';
    
    if (!generatedText) {
      console.warn('No response from semantic retrieval, using all knowledge base items');
      return {
        products: knowledgeBase.products || [],
        caseStudies: knowledgeBase.caseStudies || [],
        metrics: knowledgeBase.metrics || [],
        recentNews: knowledgeBase.recentNews || [],
        contentAssets: knowledgeBase.contentAssets || [],
      };
    }

    // Parse JSON response (may have markdown code blocks)
    let parsed: {
      products?: number[];
      caseStudies?: number[];
      metrics?: number[];
      recentNews?: number[];
      contentAssets?: number[];
    } = {};

    try {
      // Clean and extract JSON from response
      let jsonText = generatedText.trim();
      
      // Remove markdown code blocks
      jsonText = jsonText.replace(/```json\s*/gi, '').replace(/```\s*$/g, '').trim();
      
      // Try to find JSON object boundaries if there's extra text
      const jsonMatch = jsonText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        jsonText = jsonMatch[0];
      }
      
      // Fix common JSON issues
      // 1. Find JSON object boundaries
      const firstBrace = jsonText.indexOf('{');
      if (firstBrace < 0) {
        throw new Error('No JSON object found in response');
      }
      
      const lastBrace = jsonText.lastIndexOf('}');
      
      if (lastBrace <= firstBrace) {
        // Incomplete JSON - try to fix it by finding valid closing point
        let openBraces = 0;
        let openBrackets = 0;
        let inString = false;
        let escapeNext = false;
        let lastValidIndex = -1;
        
        for (let i = firstBrace; i < jsonText.length; i++) {
          const char = jsonText[i];
          
          if (escapeNext) {
            escapeNext = false;
            continue;
          }
          
          if (char === '\\') {
            escapeNext = true;
            continue;
          }
          
          if (char === '"' && !escapeNext) {
            inString = !inString;
            continue;
          }
          
          if (inString) continue;
          
          if (char === '{') openBraces++;
          if (char === '}') {
            openBraces--;
            if (openBraces === 0 && openBrackets === 0) {
              lastValidIndex = i;
            }
          }
          if (char === '[') openBrackets++;
          if (char === ']') openBrackets--;
        }
        
        if (lastValidIndex >= firstBrace) {
          jsonText = jsonText.substring(firstBrace, lastValidIndex + 1);
        } else {
          // No valid closing found - try to close incomplete structures
          let truncated = jsonText.substring(firstBrace);
          
          // Close any open strings
          let stringOpen = false;
          let escape = false;
          for (let i = truncated.length - 1; i >= 0; i--) {
            if (truncated[i] === '\\') {
              escape = !escape;
              continue;
            }
            if (truncated[i] === '"' && !escape) {
              stringOpen = !stringOpen;
              break;
            }
            escape = false;
          }
          
          if (stringOpen) {
            truncated = truncated.replace(/"([^"]*)$/, '"$1"');
          }
          
          // Count structures properly (ignoring strings)
          openBraces = 0;
          openBrackets = 0;
          inString = false;
          escapeNext = false;
          
          for (let i = 0; i < truncated.length; i++) {
            const char = truncated[i];
            if (escapeNext) {
              escapeNext = false;
              continue;
            }
            if (char === '\\') {
              escapeNext = true;
              continue;
            }
            if (char === '"' && !escapeNext) {
              inString = !inString;
              continue;
            }
            if (inString) continue;
            if (char === '{') openBraces++;
            if (char === '}') openBraces--;
            if (char === '[') openBrackets++;
            if (char === ']') openBrackets--;
          }
          
          // Remove incomplete trailing content
          truncated = truncated.replace(/,\s*$/, '');
          truncated = truncated.replace(/:\s*$/, ': []');
          
          // Close brackets and braces
          while (openBrackets > 0) {
            truncated += ']';
            openBrackets--;
          }
          while (openBraces > 0) {
            truncated += '}';
            openBraces--;
          }
          
          jsonText = truncated;
        }
      } else {
        jsonText = jsonText.substring(firstBrace, lastBrace + 1);
      }
      
      // Fix trailing commas
      jsonText = jsonText.replace(/,(\s*[}\]])/g, '$1');
      
      // 5. Fix trailing commas before closing brackets/braces
      jsonText = jsonText.replace(/,(\s*[}\]])/g, '$1');
      
      // 6. Remove any trailing incomplete property names (e.g., "products": [)
      jsonText = jsonText.replace(/,\s*"[^"]*"\s*:\s*$/, '');
      jsonText = jsonText.replace(/,\s*"[^"]*"\s*:\s*\[?\s*$/, '');
      
      // 7. Handle incomplete/truncated JSON responses
      // Check if JSON ends with incomplete string (common truncation pattern)
      if (jsonText.match(/"[^"]*$/)) {
        // Find the last complete property
        const propertyPatterns = [
          /"products"\s*:\s*\[[^\]]*\]/g,
          /"caseStudies"\s*:\s*\[[^\]]*\]/g,
          /"metrics"\s*:\s*\[[^\]]*\]/g,
          /"recentNews"\s*:\s*\[[^\]]*\]/g,
          /"contentAssets"\s*:\s*\[[^\]]*\]/g,
        ];
        
        let lastCompleteIndex = -1;
        for (const pattern of propertyPatterns) {
          const matches = Array.from(jsonText.matchAll(pattern));
          if (matches.length > 0) {
            const lastMatch = matches[matches.length - 1];
            const matchEnd = lastMatch.index! + lastMatch[0].length;
            if (matchEnd > lastCompleteIndex) {
              lastCompleteIndex = matchEnd;
            }
          }
        }
        
        // If we found a complete property, truncate everything after it
        if (lastCompleteIndex >= 0) {
          const afterComplete = jsonText.substring(lastCompleteIndex).trim();
          // If there's incomplete content after the last complete property, remove it
          if (afterComplete && !afterComplete.match(/^\s*[,}\]]/)) {
            jsonText = jsonText.substring(0, lastCompleteIndex);
          }
        } else {
          // No complete properties found - remove incomplete trailing content
          // Find the last valid closing bracket/brace
          const lastValidClose = Math.max(
            jsonText.lastIndexOf(']'),
            jsonText.lastIndexOf('}')
          );
          if (lastValidClose >= 0) {
            jsonText = jsonText.substring(0, lastValidClose + 1);
          }
        }
      }
      
      // 8. Remove incomplete property definitions at the end
      // Pattern: ,\n  "propertyName": "incomplete or ,\n  "propertyName": [
      jsonText = jsonText.replace(/,\s*"[^"]*"\s*:\s*"[^"]*$/, '');
      jsonText = jsonText.replace(/,\s*"[^"]*"\s*:\s*\[[^\]]*$/, '');
      
      // 9. Ensure JSON is properly closed
      // Count braces and brackets to ensure they're balanced
      let openBraces = 0;
      let openBrackets = 0;
      let inString = false;
      let escapeNext = false;
      
      for (let i = 0; i < jsonText.length; i++) {
        const char = jsonText[i];
        if (escapeNext) {
          escapeNext = false;
          continue;
        }
        if (char === '\\') {
          escapeNext = true;
          continue;
        }
        if (char === '"' && !escapeNext) {
          inString = !inString;
          continue;
        }
        if (inString) continue;
        
        if (char === '{') openBraces++;
        if (char === '}') openBraces--;
        if (char === '[') openBrackets++;
        if (char === ']') openBrackets--;
      }
      
      // Close any unclosed structures
      while (openBrackets > 0) {
        jsonText += ']';
        openBrackets--;
      }
      while (openBraces > 0) {
        jsonText += '}';
        openBraces--;
      }
      
      // Validate JSON structure before parsing
      // Check that we have at least one complete property
      const hasCompleteProperty = /"(?:products|caseStudies|metrics|recentNews|contentAssets)"\s*:\s*\[[^\]]*\]/.test(jsonText);
      if (!hasCompleteProperty && jsonText.includes('{')) {
        // If we have a JSON object but no complete properties, it's likely truncated
        throw new Error('JSON response appears to be truncated - no complete properties found');
      }
      
      // Try parsing
      parsed = JSON.parse(jsonText);
      
      // Validate parsed structure
      if (typeof parsed !== 'object' || parsed === null) {
        throw new Error('Parsed result is not an object');
      }
      
      // Ensure all expected properties exist (even if empty)
      if (!parsed.products) parsed.products = [];
      if (!parsed.caseStudies) parsed.caseStudies = [];
      if (!parsed.metrics) parsed.metrics = [];
      if (!parsed.recentNews) parsed.recentNews = [];
      if (!parsed.contentAssets) parsed.contentAssets = [];
      
    } catch (error) {
      console.warn('Failed to parse semantic retrieval response, using all knowledge base items:', error);
      console.warn('Raw response:', generatedText.substring(0, 500)); // Log first 500 chars for debugging
      return {
        products: knowledgeBase.products || [],
        caseStudies: knowledgeBase.caseStudies || [],
        metrics: knowledgeBase.metrics || [],
        recentNews: knowledgeBase.recentNews || [],
        contentAssets: knowledgeBase.contentAssets || [],
      };
    }

    // Retrieve selected items
    const selected = {
      products: (parsed.products || []).map((idx: number) => allItems.products[idx]?.item).filter(Boolean) as ProductService[],
      caseStudies: (parsed.caseStudies || []).map((idx: number) => allItems.caseStudies[idx]?.item).filter(Boolean) as CaseStudy[],
      metrics: (parsed.metrics || []).map((idx: number) => allItems.metrics[idx]?.item).filter(Boolean) as BusinessMetric[],
      recentNews: (parsed.recentNews || []).map((idx: number) => allItems.recentNews[idx]?.item).filter(Boolean) as RecentNews[],
      contentAssets: (parsed.contentAssets || []).map((idx: number) => allItems.contentAssets[idx]?.item).filter(Boolean) as ContentAsset[],
    };

    console.log('📚 Semantic RAG retrieval:', {
      theme: context.theme,
      purpose: context.primaryPurpose,
      selected: {
        products: selected.products.length,
        caseStudies: selected.caseStudies.length,
        metrics: selected.metrics.length,
        recentNews: selected.recentNews.length,
        contentAssets: selected.contentAssets.length,
      },
    });

    return selected;
  } catch (error) {
    console.error('Error in semantic RAG retrieval, falling back to all knowledge base items:', error);
    // Fallback to all items if retrieval fails
    return {
      products: knowledgeBase.products || [],
      caseStudies: knowledgeBase.caseStudies || [],
      metrics: knowledgeBase.metrics || [],
      recentNews: knowledgeBase.recentNews || [],
      contentAssets: knowledgeBase.contentAssets || [],
    };
  }
}

/**
 * Format business context data for prompt from retrieved knowledge base items
 */
function formatBusinessContextForPrompt(kbItems: {
  products: ProductService[];
  caseStudies: CaseStudy[];
  metrics: BusinessMetric[];
  recentNews: RecentNews[];
  contentAssets: ContentAsset[];
}): string {
  const parts: string[] = []

  // Products & Services
  if (kbItems.products && kbItems.products.length > 0) {
    const productsList = kbItems.products.map((p, idx) => {
      const features = Array.isArray(p.keyFeatures) ? p.keyFeatures.join(', ') : p.keyFeatures || ''
      const benefits = Array.isArray(p.benefits) ? p.benefits.join(', ') : p.benefits || ''
      return `${idx + 1}. ${p.name}: ${p.description}${features ? ` | Features: ${features}` : ''}${benefits ? ` | Benefits: ${benefits}` : ''}${p.pricing ? ` | Pricing: ${p.pricing}` : ''}`
    }).join('\n')
    parts.push(`PRODUCTS/SERVICES:\n${productsList}`)
  }

  // Case Studies
  if (kbItems.caseStudies && kbItems.caseStudies.length > 0) {
    const caseStudiesList = kbItems.caseStudies.map((cs, idx) => {
      return `${idx + 1}. ${cs.customerName} (${cs.industry}): Problem - ${cs.problem} | Solution - ${cs.solution} | Results - ${cs.results}`
    }).join('\n')
    parts.push(`CUSTOMER SUCCESS STORIES:\n${caseStudiesList}`)
  }

  // Metrics
  if (kbItems.metrics && kbItems.metrics.length > 0) {
    const metricsList = kbItems.metrics.map(m => m.description).join(', ')
    parts.push(`KEY METRICS: ${metricsList}`)
  }

  // Recent News
  if (kbItems.recentNews && kbItems.recentNews.length > 0) {
    const newsList = kbItems.recentNews.map((n, idx) => {
      return `${idx + 1}. [${n.date}] ${n.headline}: ${n.details}`
    }).join('\n')
    parts.push(`RECENT NEWS & MILESTONES:\n${newsList}`)
  }

  // Content Assets
  if (kbItems.contentAssets && kbItems.contentAssets.length > 0) {
    const assetsList = kbItems.contentAssets.map((a, idx) => {
      return `${idx + 1}. [${a.type.toUpperCase()}] ${a.title}: ${a.summary}${a.url ? ` | URL: ${a.url}` : ''}`
    }).join('\n')
    parts.push(`CONTENT ASSETS TO REFERENCE:\n${assetsList}`)
  }

  return parts.length > 0 ? parts.join('\n\n') : ''
}

/**
 * Format target audience data for prompt from BrandDNA structure
 */
function formatTargetAudienceForPrompt(brandDna: BrandDNA | null, fallbackAudience?: string): string {
  // Use targetAudience block from BrandDNA
  if (brandDna?.targetAudience) {
    const fields = brandDna.targetAudience; // Safe: we've checked brandDna is not null above
    const parts: string[] = [];
    
    // Demographics
    if (fields.ageRange && fields.ageRange.length > 0) {
      parts.push(`Age: ${fields.ageRange.join(', ')}`);
    }
    if (fields.gender) {
      parts.push(`Gender: ${fields.gender}`);
    }
    if (fields.location && fields.location.length > 0) {
      parts.push(`Location: ${fields.location.join(', ')}`);
    }
    if (fields.incomeLevel) {
      parts.push(`Income: ${fields.incomeLevel}`);
    }
    if (fields.businessType) {
      parts.push(`Business Type: ${fields.businessType}`);
    }
    
    // Psychographics
    if (fields.interests && fields.interests.length > 0) {
      parts.push(`Interests: ${fields.interests.join(', ')}`);
    }
    if (fields.lifestyle && fields.lifestyle.length > 0) {
      parts.push(`Lifestyle: ${fields.lifestyle.join(', ')}`);
    }
    
    // Pain Points & Goals
    if (fields.painPoints) {
      parts.push(`Pain Points: ${fields.painPoints}`);
    }
    if (fields.goals) {
      parts.push(`Goals: ${fields.goals}`);
    }
    
    // Behavior
    if (fields.buyingMotivations && fields.buyingMotivations.length > 0) {
      parts.push(`Buying Motivations: ${fields.buyingMotivations.join(', ')}`);
    }
    if (fields.decisionStyle && fields.decisionStyle.length > 0) {
      parts.push(`Decision Style: ${fields.decisionStyle.join(', ')}`);
    }
    
    // Digital Behavior
    if (fields.favoritePlatforms && fields.favoritePlatforms.length > 0) {
      parts.push(`Platforms: ${fields.favoritePlatforms.join(', ')}`);
    }
    if (fields.influencers) {
      parts.push(`Influencers: ${fields.influencers}`);
    }
    
    // Brand Relationship
    if (fields.brandPerception && fields.brandPerception.length > 0) {
      parts.push(`Brand Perception: ${fields.brandPerception.join(', ')}`);
    }
    
    return parts.length > 0 ? parts.join('; ') : (fallbackAudience || 'general audience');
  }
  
  return fallbackAudience || 'general audience';
}

// Initialize Vertex AI
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';
const LOCATION = process.env.NEXT_PUBLIC_LOCATION || 'europe-west1';

const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: LOCATION,
});

// Content angles for variety
const CONTENT_ANGLES = [
  'problem-solution focus',
  'benefit and value proposition',
  'social proof and credibility',
  'urgency and FOMO',
  'curiosity and intrigue',
  'educational insight',
  'story-driven narrative',
  'question-based engagement',
];

const HOOK_STYLES = [
  'Ask a provocative question',
  'Share a surprising statistic or fact',
  'Tell a relatable mini-story',
  'State a bold contrarian claim',
  'Create urgency with time-sensitivity',
  'Spark curiosity with an incomplete thought',
  'Use a direct call-out to the audience',
  'Start with an emoji and energy',
];

/**
 * Helper function to download image from URL and convert to base64
 */
async function imageUrlToBase64(imageUrl: string): Promise<{ data: string; mimeType: string }> {
  try {
    // For Firebase Storage URLs, use admin SDK directly
    if (imageUrl.includes('firebasestorage.googleapis.com')) {
      // Ensure Firebase Admin is initialized
      initializeAdmin();
      
      // Extract the path from Firebase Storage URL
      // Format: https://firebasestorage.googleapis.com/v0/b/bucket-name/o/path%2Fto%2Ffile.webp?alt=media&token=...
      const pathMatch = imageUrl.match(/\/o\/(.+?)(\?|$)/);
      if (pathMatch && pathMatch[1]) {
        const path = decodeURIComponent(pathMatch[1]);
        const bucket = admin.storage().bucket();
        const file = bucket.file(path);
        
        // Check if file exists
        const [exists] = await file.exists();
        if (!exists) {
          throw new Error(`File not found in storage: ${path}`);
        }
        
        // Download file
        const [fileBuffer] = await file.download();
        
        // Get content type from metadata
        const [metadata] = await file.getMetadata();
        const contentType = metadata.contentType || 'image/png';
        
        // Convert to base64
        const base64 = fileBuffer.toString('base64');
        
        return { data: base64, mimeType: contentType };
      }
    }

    // For other URLs, fetch directly
    const response = await fetch(imageUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AntworkBot/1.0)',
      },
    });
    
    if (!response.ok) {
      throw new Error(`Failed to fetch image: ${response.statusText}`);
    }
    
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const base64 = buffer.toString('base64');
    const mimeType = response.headers.get('content-type') || 'image/png';
    
    return { data: base64, mimeType };
  } catch (error) {
    console.error('Error converting image URL to base64:', error);
    throw error;
  }
}

/**
 * Helper function to determine if a URL is an image
 */
function isImageUrl(url: string): boolean {
  const urlLower = url.toLowerCase();
  // Allow query parameters (e.g. ?alt=media) by checking for ? or end of string after extension
  return /\.(jpg|jpeg|png|gif|webp|bmp|svg)(\?|$)/i.test(urlLower) || 
         urlLower.includes('image') || 
         urlLower.includes('generated-image');
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { 
      workspaceId, 
      brandName, 
      campaign, 
      targetAudience,
      contentTheme,
      postStructure,
      primaryPurpose,
      toneOfVoice,
      length,
      includeHashtags,
      format, // Array of formats like ['Text', 'Image']
      existingContent, // For refinement: existing post content
      refinementPrompt, // For refinement: user's refinement instructions
      mediaUrls // Array of media URLs (for carousel images)
    } = body;

    // Debug logging for media URLs
    console.log('📎 API received mediaUrls:', {
      mediaUrls,
      isArray: Array.isArray(mediaUrls),
      length: Array.isArray(mediaUrls) ? mediaUrls.length : 0,
      type: typeof mediaUrls,
      urls: Array.isArray(mediaUrls) ? mediaUrls : []
    });

    // Determine if this is a refinement request
    // If existingContent has text, it's a refinement; if empty/undefined, it's new generation
    // We always pass both existingContent and refinementPrompt now, so check if content exists
    const isRefinement = existingContent && existingContent.trim().length > 0 && refinementPrompt;

    console.log('Gemini API Request:', { 
      workspaceId, 
      brandName,
      postStructure,
      theme: contentTheme,
      primaryPurpose,
      toneOfVoice,
      length,
      targetAudience,
      isRefinement,
      hasMediaUrls: !!(mediaUrls && Array.isArray(mediaUrls) && mediaUrls.length > 0),
      mediaUrlsCount: mediaUrls && Array.isArray(mediaUrls) ? mediaUrls.length : 0
    });

    if (!workspaceId || !brandName) {
      return NextResponse.json(
        { error: 'workspaceId and brandName are required' },
        { status: 400 }
      );
    }

    // Fetch brand DNA from Firestore (optional - will gracefully handle if not found)
    let brandDna: BrandDNA | null = null;
    const brandDnaQuery = await adminDb
      .collection('brand_dna')
      .where('workspaceId', '==', workspaceId)
      .limit(1)
      .get();

    if (!brandDnaQuery.empty) {
      brandDna = brandDnaQuery.docs[0].data() as BrandDNA;
      
      // Validate brand name matches (log warning but continue)
      if (brandDna.brandIdentity?.brandName !== brandName) {
        console.warn(`[Post Generation] Brand name mismatch: expected "${brandName}", found "${brandDna.brandIdentity?.brandName}". Continuing with found brand DNA.`);
      }
    } else {
      console.warn(`[Post Generation] Brand DNA not found for workspace ${workspaceId}. Generating content without brand DNA context.`);
    }

    // For refinement, skip knowledge base retrieval and variety parameters
    let contentAngle = '';
    let hookStyle = '';
    let businessContext = '';
    
    if (!isRefinement) {
      // Select variety parameters randomly for content diversity
      const randomIndex = Math.floor(Math.random() * CONTENT_ANGLES.length);
      contentAngle = CONTENT_ANGLES[randomIndex];
      hookStyle = HOOK_STYLES[randomIndex];

      // Retrieve relevant knowledge base items using semantic RAG
      const relevantKBItems = await retrieveRelevantKnowledgeBase(workspaceId, {
        theme: contentTheme,
        primaryPurpose,
        contentTheme,
        campaignDescription: campaign?.description,
      });

      // Format business context from retrieved knowledge base items
      businessContext = formatBusinessContextForPrompt(relevantKBItems);
    }

    // Check content format - support both old format names and new format names
    const formats = Array.isArray(format) ? format : format ? [format] : ['Text-only'];
    const needsImage = formats.includes('Text+Image') || formats.includes('Image') || formats.some(f => f.toLowerCase().includes('image'));
    const needsText = formats.includes('Text-only') || formats.includes('Text+Image') || formats.includes('Text') || formats.length === 0;

    // Process media URLs for both refinement and new content generation (download images and convert to base64)
    let mediaImages: Array<{ data: string; mimeType: string }> = [];
    if (mediaUrls && Array.isArray(mediaUrls) && mediaUrls.length > 0) {
      try {
        // Filter to only image URLs
        const imageUrls = mediaUrls.filter(isImageUrl);
        console.log(`🖼️ Image URL filtering: ${imageUrls.length} valid image(s) out of ${mediaUrls.length} media URL(s)`);
        if (imageUrls.length < mediaUrls.length) {
          const filteredOut = mediaUrls.filter(url => !isImageUrl(url));
          console.log(`⚠️ Filtered out ${filteredOut.length} non-image URL(s):`, filteredOut);
        }
        
        if (imageUrls.length > 0) {
          const context = isRefinement ? 'text refinement' : 'content generation';
          console.log(`📸 Processing ${imageUrls.length} carousel image(s) for ${context}`);
          
          // Download and convert images to base64 (limit to 10 images max for performance)
          const imagesToProcess = imageUrls.slice(0, 10);
          mediaImages = await Promise.all(
            imagesToProcess.map(url => imageUrlToBase64(url))
          );
          
          console.log(`✅ Successfully processed ${mediaImages.length} image(s) for ${context}`);
        }
      } catch (error) {
        console.warn('⚠️ Failed to process some carousel images, continuing without them:', error);
        // Continue without images if processing fails
      }
    }
    
    // Unified prompt for both generation and refinement
    // If existingContent is provided and not empty, treat as refinement; otherwise, treat as new generation
    const hasExistingContent = existingContent && existingContent.trim().length > 0;
    const actionWord = hasExistingContent ? 'refining' : 'creating';
    
    // Check if the refinement prompt mentions describing an image (define early so it can be used in warning check)
    const refinementPromptLower = (refinementPrompt || '').toLowerCase();
    const wantsImageDescription = refinementPromptLower.includes('describe') && 
      (refinementPromptLower.includes('image') || refinementPromptLower.includes('picture') || refinementPromptLower.includes('photo'));
    
    // Warn if user wants to describe image but no media URLs were provided (check after processing)
    if (wantsImageDescription && mediaImages.length === 0) {
      console.warn('⚠️ User requested image description but no media URLs were provided or could be processed. Media URLs:', mediaUrls);
    }

    const completePostInstructions = `- IMPORTANT: Write a COMPLETE, FINISHED post - do not cut off mid-sentence
- Complete all thoughts and ideas - never truncate the message
- Write a full, coherent post from start to finish
`;
    
    const prompt = hasExistingContent ? `You are a social media content creator. Refine and improve the following social media post based on the user's instructions.

CRITICAL: The user's instructions below are your PRIMARY priority. Follow them exactly and prioritize them over any other guidance in this prompt.

${hasExistingContent ? `EXISTING POST CONTENT:
${existingContent}

` : ''}USER'S ${hasExistingContent ? 'REFINEMENT ' : ''}INSTRUCTIONS (HIGHEST PRIORITY):
${refinementPrompt || 'Create engaging social media content'}

IMPORTANT: The user's instructions above take precedence over all other instructions. Follow them first and foremost.

${mediaImages.length > 0 ? `ATTACHED MEDIA:
This post includes ${mediaImages.length} image(s) in a carousel. Please review the attached image(s) and ensure your text:
- Accurately describes or references what is shown in the images (if the user's instructions mention describing the image, make this your primary focus)
- Provides context that complements the visual content
- Works cohesively with the images to tell a complete story
- Does not contradict what is visible in the images
- If the user's instructions specifically request describing the image(s), provide detailed descriptions of visual elements, colors, composition, text, logos, and any visible content

` : ''}BRAND PROFILE:
- Brand Name: ${brandDna?.brandIdentity?.brandName || 'N/A'}
- Tagline: ${brandDna?.brandIdentity?.tagline || 'N/A'}
- Mission: ${brandDna?.brandIdentity?.mission || 'N/A'}
- Industry: ${brandDna?.brandIdentity?.industry || 'N/A'}
- Tone of Voice: ${Array.isArray(brandDna?.contentGuidelines?.toneOfVoice) ? brandDna.contentGuidelines.toneOfVoice.join(', ') : (brandDna?.contentGuidelines?.toneOfVoice || 'Professional')}
- Values: ${Array.isArray(brandDna?.brandIdentity?.values) ? brandDna.brandIdentity.values.join(', ') : (brandDna?.brandIdentity?.values || 'N/A')}
- Target Audience: ${brandDna ? formatTargetAudienceForPrompt(brandDna, targetAudience) : 'N/A'}
- Key Messages: ${brandDna?.contentGuidelines?.keyMessages || 'N/A'}
- Content Themes: ${brandDna?.contentGuidelines?.contentThemes || contentTheme || 'N/A'}

${!hasExistingContent && businessContext ? `KNOWLEDGE BASE CONTEXT (RAG-RETRIEVED RELEVANT DATA - USE THIS REAL DATA TO GROUND YOUR CONTENT):
${businessContext}

CRITICAL INSTRUCTIONS FOR USING KNOWLEDGE BASE DATA:
- IMPORTANT: The user's instructions above take priority. Only use knowledge base data if it aligns with what the user requested.
- These items were specifically selected because they are RELEVANT to this post's theme and purpose
- You MUST reference specific products, customer stories, metrics, or news from the Knowledge Base Context above
- Use REAL names, facts, and details from the Knowledge Base - DO NOT make up or fabricate information
- When the theme is "Customer Stories" or "Case Studies", prioritize using the actual customer success stories listed above
- When the theme is "Product Education", reference the specific products/services listed above
- When the purpose is to "Educate", use concrete metrics and facts from the Knowledge Base
- Ground your content in these real examples to make it credible and authentic
- However, if the user's instructions conflict with or don't require knowledge base content, prioritize the user's instructions

` : ''}${!hasExistingContent ? `CAMPAIGN:
- Name: ${campaign?.name || 'General Content'}
- Description: ${campaign?.description || 'N/A'}
- Target Audience: ${targetAudience || 'N/A'}
- Theme: ${contentTheme || 'N/A'}

POST REQUIREMENTS:
${postStructure && postStructure.trim() ? `- Post Structure: ${postStructure} (follow this structure exactly)` : `- Content Angle: ${contentAngle}`}
${postStructure && postStructure.trim() ? `- Hook Style: Use a hook that matches the ${postStructure} structure` : `- Hook Style: ${hookStyle}`}
${primaryPurpose && primaryPurpose.trim() ? `- Primary Purpose: ${primaryPurpose} (this post should ${primaryPurpose.toLowerCase()} the audience)` : ''}
${toneOfVoice && toneOfVoice.trim() ? `- Tone of Voice: ${toneOfVoice} (use this specific tone throughout)` : `- Match the brand's tone (${Array.isArray(brandDna?.contentGuidelines?.toneOfVoice) ? brandDna.contentGuidelines.toneOfVoice.join(', ') : (brandDna?.contentGuidelines?.toneOfVoice || 'Professional')})`}
${length && length.trim() ? `- Length: ${length} (strictly adhere to this length requirement)` : '- Keep it concise and engaging (ideal for social media)'}
${contentTheme && contentTheme.trim() ? `- Content Theme: ${contentTheme} (focus on this theme)` : ''}
${needsImage ? '- CRITICAL: This post will include an image. Write the text so it either: (1) describes or references what the image shows, (2) provides context for the image, or (3) complements the image content. The text and image should work together to tell a cohesive story.' : ''}
- Make this post UNIQUE and DIFFERENT from others in the campaign
- Match the brand's values (${Array.isArray(brandDna?.brandIdentity?.values) ? brandDna.brandIdentity.values.join(', ') : (brandDna?.brandIdentity?.values || 'N/A')})
${businessContext ? `- NOTE: Knowledge Base Context is available above. Use it to support your content, but prioritize the user's instructions above all else. Only reference knowledge base data if it aligns with what the user requested.
` : ''}
${includeHashtags === 'never' ? '- DO NOT include any hashtags in this post' : includeHashtags === 'always' ? '- MUST include relevant hashtags at the end of the post' : '- Include relevant hashtags if appropriate'}
` : ''}INSTRUCTIONS:
${hasExistingContent ? `- CRITICAL: Follow the user's refinement instructions above as your PRIMARY priority. The user's instructions take precedence over all other guidance.
- Maintain the brand's tone and voice
- Keep the core message and intent of the original post
- Apply the requested changes while preserving what works well
` : ''}${mediaImages.length > 0 ? `- IMPORTANT: Consider the attached image(s) when ${actionWord} the text - ensure the text accurately describes or complements what is shown in the images
- If the user's instructions mention describing the image(s), make that your primary focus
` : ''}- Ensure the post is complete and ready to publish
- DO NOT include explanations, preambles, or meta-commentary
- DO NOT include placeholder links like "[Link to...]"
- CRITICAL: DO NOT use any markdown formatting (no **bold**, *italic*, __underline__, etc.)
- Social media platforms do not support rich text formatting - use plain text only
${!hasExistingContent ? completePostInstructions : ''}
- Return ONLY the ${hasExistingContent ? 'refined' : 'complete'} post text in plain text format, ready to publish

Generate the REFINED social media post:`
      : `You are a social media content creator. Generate a unique social media post based on the following:

CRITICAL: The user's instructions below are your PRIMARY priority. Follow them exactly and prioritize them over any other guidance in this prompt.

USER'S INSTRUCTIONS (HIGHEST PRIORITY):
${refinementPrompt || 'Create engaging social media content'}

IMPORTANT: The user's instructions above take precedence over all other instructions. Follow them first and foremost.

BRAND PROFILE:
- Brand Name: ${brandDna?.brandIdentity?.brandName || 'N/A'}
- Tagline: ${brandDna?.brandIdentity?.tagline || 'N/A'}
- Mission: ${brandDna?.brandIdentity?.mission || 'N/A'}
- Industry: ${brandDna?.brandIdentity?.industry || 'N/A'}
- Tone of Voice: ${Array.isArray(brandDna?.contentGuidelines?.toneOfVoice) ? brandDna.contentGuidelines.toneOfVoice.join(', ') : (brandDna?.contentGuidelines?.toneOfVoice || 'Professional')}
- Values: ${Array.isArray(brandDna?.brandIdentity?.values) ? brandDna.brandIdentity.values.join(', ') : (brandDna?.brandIdentity?.values || 'N/A')}
- Target Audience: ${brandDna ? formatTargetAudienceForPrompt(brandDna, targetAudience) : 'N/A'}
- Key Messages: ${brandDna?.contentGuidelines?.keyMessages || 'N/A'}
- Content Themes: ${brandDna?.contentGuidelines?.contentThemes || contentTheme || 'N/A'}
- Competitive Differentiators: ${brandDna?.brandIdentity?.competitiveDifferentiators || 'N/A'}
${brandDna?.contentGuidelines?.doNotMention ? `- DO NOT MENTION: ${brandDna.contentGuidelines.doNotMention}` : ''}
${brandDna?.brandIdentity?.website ? `- Website: ${brandDna.brandIdentity.website}` : ''}

${businessContext ? `KNOWLEDGE BASE CONTEXT (RAG-RETRIEVED RELEVANT DATA - USE THIS REAL DATA TO GROUND YOUR CONTENT):
${businessContext}

CRITICAL INSTRUCTIONS FOR USING KNOWLEDGE BASE DATA:
- IMPORTANT: The user's instructions above take priority. Only use knowledge base data if it aligns with what the user requested.
- These items were specifically selected because they are RELEVANT to this post's theme and purpose
- You MUST reference specific products, customer stories, metrics, or news from the Knowledge Base Context above
- Use REAL names, facts, and details from the Knowledge Base - DO NOT make up or fabricate information
- When the theme is "Customer Stories" or "Case Studies", prioritize using the actual customer success stories listed above
- When the theme is "Product Education", reference the specific products/services listed above
- When the purpose is to "Educate", use concrete metrics and facts from the Knowledge Base
- Ground your content in these real examples to make it credible and authentic
- However, if the user's instructions conflict with or don't require knowledge base content, prioritize the user's instructions

` : ''}

CAMPAIGN:
- Name: ${campaign?.name || 'General Content'}
- Description: ${campaign?.description || 'N/A'}
- Target Audience: ${targetAudience || 'N/A'}
- Theme: ${contentTheme || 'N/A'}

POST REQUIREMENTS:
${postStructure && postStructure.trim() ? `- Post Structure: ${postStructure} (follow this structure exactly)` : `- Content Angle: ${contentAngle}`}
${postStructure && postStructure.trim() ? `- Hook Style: Use a hook that matches the ${postStructure} structure` : `- Hook Style: ${hookStyle}`}
${primaryPurpose && primaryPurpose.trim() ? `- Primary Purpose: ${primaryPurpose} (this post should ${primaryPurpose.toLowerCase()} the audience)` : ''}
${toneOfVoice && toneOfVoice.trim() ? `- Tone of Voice: ${toneOfVoice} (use this specific tone throughout)` : `- Match the brand's tone (${Array.isArray(brandDna?.contentGuidelines?.toneOfVoice) ? brandDna.contentGuidelines.toneOfVoice.join(', ') : (brandDna?.contentGuidelines?.toneOfVoice || 'Professional')})`}
${length && length.trim() ? `- Length: ${length} (strictly adhere to this length requirement)` : '- Keep it concise and engaging (ideal for social media)'}
${contentTheme && contentTheme.trim() ? `- Content Theme: ${contentTheme} (focus on this theme)` : ''}
${mediaImages.length > 0 ? `ATTACHED MEDIA:
This post includes ${mediaImages.length} image(s) in a carousel. Please review the attached image(s) and create text that:
- Accurately describes or references what is shown in the images
- Provides context that complements the visual content
- Works cohesively with the images to tell a complete story
- Does not contradict what is visible in the images
- Enhances the viewer's understanding of the images

` : needsImage ? '- CRITICAL: This post will include an image. Write the text so it either: (1) describes or references what the image shows, (2) provides context for the image, or (3) complements the image content. The text and image should work together to tell a cohesive story.' : ''}
- Make this post UNIQUE and DIFFERENT from others in the campaign
- Match the brand's values (${Array.isArray(brandDna?.brandIdentity?.values) ? brandDna.brandIdentity.values.join(', ') : (brandDna?.brandIdentity?.values || 'N/A')})
${businessContext ? `- NOTE: Knowledge Base Context is available above. Use it to support your content, but prioritize the user's instructions above all else. Only reference knowledge base data if it aligns with what the user requested.
` : ''}
${includeHashtags === 'never' ? '- DO NOT include any hashtags in this post' : includeHashtags === 'always' ? '- MUST include relevant hashtags at the end of the post' : '- Include relevant hashtags if appropriate'}
INSTRUCTIONS:
- CRITICAL: Follow the user's instructions above as your PRIMARY priority. The user's instructions take precedence over all other guidance.
- IMPORTANT: Write a COMPLETE, FINISHED post - do not cut off mid-sentence
- Complete all thoughts and ideas - never truncate the message
- Write a full, coherent post from start to finish
- DO NOT include explanations, preambles, or meta-commentary
- DO NOT include placeholder links like "[Link to...]"
- CRITICAL: DO NOT use any markdown formatting (no **bold**, *italic*, __underline__, etc.)
- Social media platforms do not support rich text formatting - use plain text only
- If you want to emphasize text, use capitalization, spacing, or punctuation instead of markdown
- Return ONLY the complete post text in plain text format, ready to publish

Generate the COMPLETE social media post:`;

    // Initialize Gemini model for text generation
    const textModel = vertexAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
    });

    let generatedText = '';
    let textTokenUsage = { promptTokens: 0, outputTokens: 0, totalTokens: 0, creditsUsed: 0 };
    let generatedImage: { base64Data?: string; mimeType?: string } | null = null;
    let imageTokenUsage = { promptTokens: 0, outputTokens: 0, totalTokens: 0, creditsUsed: 0 };

    // Generate text content if needed
    if (needsText) {
      // Build parts array - include images if carousel media is attached (for both refinement and generation)
      const parts: Array<{ text?: string; inlineData?: { data: string; mimeType: string } }> = [];
      
      // Add images FIRST if carousel media is attached (Gemini processes images before text)
      if (mediaImages.length > 0) {
        const context = isRefinement ? 'text refinement' : 'content generation';
        console.log(`🖼️ Including ${mediaImages.length} carousel image(s) in ${context} request`);
        for (const image of mediaImages) {
          parts.push({
            inlineData: {
              data: image.data,
              mimeType: image.mimeType,
            }
          });
        }
      }
      
      // Add text prompt AFTER images
      parts.push({ text: prompt });

      // Use retry logic to handle 429 rate limit errors
      const textResult = await retryWithBackoff(
        async () => {
          return await textModel.generateContent({
            contents: [{
              role: 'user',
              parts: parts as Array<{ text: string } | { inlineData: { data: string; mimeType: string } }>
            }],
            generationConfig: {
              temperature: 0.9, // Higher temperature for more creativity and variety
              maxOutputTokens: 8192, // Allow for complete posts (4 chars per token = ~32,000 chars max)
              topP: 0.95,
              topK: 40,
            },
          });
        },
        {
          maxRetries: 3,
          initialDelayMs: 2000, // Start with 2 second delay
          maxDelayMs: 30000, // Max 30 seconds between retries
          backoffMultiplier: 2,
          retryableErrors: (error: unknown) => {
            // Retry on 429 (rate limit) and 500+ errors
            if (error instanceof Error) {
              const message = error.message.toLowerCase();
              return (
                message.includes('429') ||
                message.includes('rate limit') ||
                message.includes('resource exhausted') ||
                message.includes('too many requests') ||
                message.includes('500') ||
                message.includes('503') ||
                message.includes('502')
              );
            }
            return false;
          },
        }
      );

      const textResponse = textResult.response;
      generatedText = textResponse.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const finishReason = textResponse.candidates?.[0]?.finishReason;

      if (!generatedText && needsText) {
        throw new Error('No text content generated from Gemini');
      }

      // Extract token usage from the response
      const usageMetadata = textResponse.usageMetadata;
      textTokenUsage = {
        promptTokens: usageMetadata?.promptTokenCount || 0,
        outputTokens: usageMetadata?.candidatesTokenCount || 0,
        totalTokens: usageMetadata?.totalTokenCount || (usageMetadata?.promptTokenCount || 0) + (usageMetadata?.candidatesTokenCount || 0),
        creditsUsed: 0,
      };

      // Calculate AI credits used for text
      const { calculateCreditsFromTokens } = await import('@/lib/ai-credits');
      textTokenUsage.creditsUsed = calculateCreditsFromTokens(textTokenUsage.promptTokens, textTokenUsage.outputTokens);

      // Check if response was truncated
      if (finishReason === 'MAX_TOKENS') {
        console.warn(`⚠️ Text response truncated! Generated ${generatedText.length} chars. Consider increasing maxOutputTokens.`);
      }

      console.log('Gemini Text Response:', generatedText.substring(0, 100) + '...');
    }

    // Generate image if needed (only after text is generated for Text+Image format)
    if (needsImage) {
      try {
        // For Text+Image format, we need the text first to create a related image
        if (!generatedText && needsText) {
          throw new Error('Text content must be generated first for Text+Image format');
        }

        // Initialize Gemini model for image generation
        const imageModel = vertexAI.getGenerativeModel({
          model: 'gemini-2.5-flash-image',
        });

        // Helper function to format brand colors
        const formatBrandColors = (colors?: { primary?: string; secondary?: string; accent?: string; background?: string; textPrimary?: string; textSecondary?: string }): string => {
          if (!colors) return 'Professional and modern colors';
          
          const colorValues: string[] = [];
          if (colors.primary) colorValues.push(`Primary: ${colors.primary}`);
          if (colors.secondary) colorValues.push(`Secondary: ${colors.secondary}`);
          if (colors.accent) colorValues.push(`Accent: ${colors.accent}`);
          if (colors.background) colorValues.push(`Background: ${colors.background}`);
          
          return colorValues.length > 0 ? colorValues.join(', ') : 'Professional and modern colors';
        };

        // Build image generation prompt that ensures the image relates to the text content
        const imagePrompt = `Create a high-quality, engaging social media image that DIRECTLY RELATES to and complements this post:

POST TEXT CONTENT (the image MUST relate to this):
${generatedText ? generatedText.substring(0, 1000) : 'No text content available'}

BRAND CONTEXT:
- Brand Name: ${brandDna?.brandIdentity?.brandName || 'N/A'}
- Industry: ${brandDna?.brandIdentity?.industry || 'N/A'}
- Brand Colors: ${brandDna ? formatBrandColors(brandDna.brandIdentity?.branding?.colors) : 'N/A'}
- Brand Tone: ${brandDna?.brandIdentity?.tone || 'Professional'}

POST CONTEXT:
- Theme: ${contentTheme || 'General'}
- Purpose: ${primaryPurpose || 'Engage'}
- Target Audience: ${targetAudience || 'General audience'}

CRITICAL REQUIREMENTS:
- The image MUST directly relate to, illustrate, or complement the post text content above
- If the text mentions specific products, concepts, or ideas, the image should visually represent them
- The image should enhance understanding of the text or provide visual context
- Use brand-appropriate colors and style that match the brand identity
- Make it suitable for social media (optimized for mobile viewing, typically 1080x1080 or 1200x630)
- Professional and on-brand design
- High quality and engaging visual
- The image should make sense when viewed alongside the text - they should tell a cohesive story`;

        // Use retry logic to handle 429 rate limit errors for image generation
        const imageResult = await retryWithBackoff(
          async () => {
            return await imageModel.generateContent({
              contents: [{
                role: 'user',
                parts: [{ text: imagePrompt }]
              }],
              generationConfig: {
                temperature: 0.7,
                maxOutputTokens: 8192,
                topP: 0.95,
                topK: 40,
              },
            });
          },
          {
            maxRetries: 3,
            initialDelayMs: 2000, // Start with 2 second delay
            maxDelayMs: 30000, // Max 30 seconds between retries
            backoffMultiplier: 2,
            retryableErrors: (error: unknown) => {
              // Retry on 429 (rate limit) and 500+ errors
              if (error instanceof Error) {
                const message = error.message.toLowerCase();
                return (
                  message.includes('429') ||
                  message.includes('rate limit') ||
                  message.includes('resource exhausted') ||
                  message.includes('too many requests') ||
                  message.includes('500') ||
                  message.includes('503') ||
                  message.includes('502')
                );
              }
              return false;
            },
          }
        );

        const imageResponse = imageResult.response;
        
        // Extract image data from response
        // Gemini 2.5 Flash Image returns image data in the response
        const imageParts = imageResponse.candidates?.[0]?.content?.parts || [];
        
        for (const part of imageParts) {
          if (part.inlineData) {
            generatedImage = {
              base64Data: part.inlineData.data,
              mimeType: part.inlineData.mimeType || 'image/png',
            };
            break;
          }
        }

        // Extract token usage for image generation
        const imageUsageMetadata = imageResponse.usageMetadata;
        imageTokenUsage = {
          promptTokens: imageUsageMetadata?.promptTokenCount || 0,
          outputTokens: imageUsageMetadata?.candidatesTokenCount || 0,
          totalTokens: imageUsageMetadata?.totalTokenCount || (imageUsageMetadata?.promptTokenCount || 0) + (imageUsageMetadata?.candidatesTokenCount || 0),
          creditsUsed: 0,
        };

        // Calculate AI credits used for image (images consume ~1,290 output tokens)
        const { calculateCreditsFromTokens } = await import('@/lib/ai-credits');
        imageTokenUsage.creditsUsed = calculateCreditsFromTokens(imageTokenUsage.promptTokens, imageTokenUsage.outputTokens);

        console.log('Gemini Image Generated:', {
          hasImage: !!generatedImage,
          mimeType: generatedImage?.mimeType,
          imageTokenUsage,
        });

        if (!generatedImage) {
          console.warn('⚠️ Image generation completed but no image data found in response');
        }
      } catch (imageError) {
        console.error('Error generating image:', imageError);
        // Don't fail the entire request if image generation fails
        // Just log the error and continue without image
      }
    }

    // Combine token usage
    const totalTokenUsage = {
      promptTokens: textTokenUsage.promptTokens + imageTokenUsage.promptTokens,
      outputTokens: textTokenUsage.outputTokens + imageTokenUsage.outputTokens,
      totalTokens: textTokenUsage.totalTokens + imageTokenUsage.totalTokens,
      creditsUsed: textTokenUsage.creditsUsed + imageTokenUsage.creditsUsed,
    };

    console.log('Total Token Usage:', totalTokenUsage);

    return NextResponse.json({
      success: true,
      content: generatedText.trim(),
      image: generatedImage ? {
        base64Data: generatedImage.base64Data,
        mimeType: generatedImage.mimeType,
      } : undefined,
      contentAngle,
      hookStyle,
      tokenUsage: totalTokenUsage,
    });

  } catch (error) {
    console.error('Gemini API Error:', error);
    return NextResponse.json({
      error: 'Failed to generate content',
      details: error instanceof Error ? error.message : String(error),
    }, { status: 500 });
  }
}

