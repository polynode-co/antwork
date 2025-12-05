import { NextRequest, NextResponse } from 'next/server';
import { VertexAI } from '@google-cloud/vertexai';
import { getAdminDb } from '@/lib/firebase-admin';
import { BrandDNA, KnowledgeBase, ProductService, CaseStudy, BusinessMetric, RecentNews, ContentAsset } from '@/types/database';
import { retryWithBackoff } from '@/lib/utils/retry';

const adminDb = getAdminDb();

// Initialize Vertex AI
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';
const LOCATION = process.env.NEXT_PUBLIC_LOCATION || 'europe-west1';

const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: LOCATION,
});

/**
 * Retrieve relevant knowledge base items using semantic RAG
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

  const contextString = [
    context.theme && `Theme: ${context.theme}`,
    context.primaryPurpose && `Purpose: ${context.primaryPurpose}`,
    context.contentTheme && `Content Theme: ${context.contentTheme}`,
    context.campaignDescription && `Campaign: ${context.campaignDescription}`,
  ].filter(Boolean).join(', ');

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

    const retrievalPrompt = `You are a semantic search system. Given the post context and available knowledge base items, select the MOST RELEVANT items.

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

Return ONLY valid JSON with no extra text:
{
  "products": [0, 2],
  "caseStudies": [1],
  "metrics": [0],
  "recentNews": [0, 1],
  "contentAssets": []
}`;

    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts: [{ text: retrievalPrompt }]
      }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 1024,
        topP: 0.95,
        topK: 40,
        responseMimeType: 'application/json',
      },
    });

    const response = result.response;
    const generatedText = response.candidates?.[0]?.content?.parts?.[0]?.text || '';
    
    if (!generatedText) {
      return {
        products: knowledgeBase.products || [],
        caseStudies: knowledgeBase.caseStudies || [],
        metrics: knowledgeBase.metrics || [],
        recentNews: knowledgeBase.recentNews || [],
        contentAssets: knowledgeBase.contentAssets || [],
      };
    }

    let parsed: {
      products?: number[];
      caseStudies?: number[];
      metrics?: number[];
      recentNews?: number[];
      contentAssets?: number[];
    } = {};

    try {
      let jsonText = generatedText.trim();
      jsonText = jsonText.replace(/```json\s*/gi, '').replace(/```\s*$/g, '').trim();
      
      // Find JSON object boundaries
      const firstBrace = jsonText.indexOf('{');
      const lastBrace = jsonText.lastIndexOf('}');
      
      if (firstBrace < 0) {
        throw new Error('No JSON object found in response');
      }
      
      if (lastBrace <= firstBrace) {
        // Incomplete JSON - try to fix it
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
          // No valid closing - try to close incomplete structures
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
          
          // Count and close structures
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
          
          truncated = truncated.replace(/,\s*$/, '');
          truncated = truncated.replace(/:\s*$/, ': []');
          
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
      
      parsed = JSON.parse(jsonText);
    } catch (error) {
      console.warn('Failed to parse semantic retrieval response, using all knowledge base items:', error);
      console.warn('Response text (first 500 chars):', generatedText.substring(0, 500));
      return {
        products: knowledgeBase.products || [],
        caseStudies: knowledgeBase.caseStudies || [],
        metrics: knowledgeBase.metrics || [],
        recentNews: knowledgeBase.recentNews || [],
        contentAssets: knowledgeBase.contentAssets || [],
      };
    }

    return {
      products: (parsed.products || []).map((idx: number) => allItems.products[idx]?.item).filter(Boolean) as ProductService[],
      caseStudies: (parsed.caseStudies || []).map((idx: number) => allItems.caseStudies[idx]?.item).filter(Boolean) as CaseStudy[],
      metrics: (parsed.metrics || []).map((idx: number) => allItems.metrics[idx]?.item).filter(Boolean) as BusinessMetric[],
      recentNews: (parsed.recentNews || []).map((idx: number) => allItems.recentNews[idx]?.item).filter(Boolean) as RecentNews[],
      contentAssets: (parsed.contentAssets || []).map((idx: number) => allItems.contentAssets[idx]?.item).filter(Boolean) as ContentAsset[],
    };
  } catch (error) {
    console.error('Error in semantic RAG retrieval, falling back to all knowledge base items:', error);
    return {
      products: knowledgeBase.products || [],
      caseStudies: knowledgeBase.caseStudies || [],
      metrics: knowledgeBase.metrics || [],
      recentNews: knowledgeBase.recentNews || [],
      contentAssets: knowledgeBase.contentAssets || [],
    };
  }
}

function formatBusinessContextForPrompt(kbItems: {
  products: ProductService[];
  caseStudies: CaseStudy[];
  metrics: BusinessMetric[];
  recentNews: RecentNews[];
  contentAssets: ContentAsset[];
}): string {
  const parts: string[] = []

  if (kbItems.products && kbItems.products.length > 0) {
    const productsList = kbItems.products.map((p, idx) => {
      const features = Array.isArray(p.keyFeatures) ? p.keyFeatures.join(', ') : p.keyFeatures || ''
      const benefits = Array.isArray(p.benefits) ? p.benefits.join(', ') : p.benefits || ''
      return `${idx + 1}. ${p.name}: ${p.description}${features ? ` | Features: ${features}` : ''}${benefits ? ` | Benefits: ${benefits}` : ''}${p.pricing ? ` | Pricing: ${p.pricing}` : ''}`
    }).join('\n')
    parts.push(`PRODUCTS/SERVICES:\n${productsList}`)
  }

  if (kbItems.caseStudies && kbItems.caseStudies.length > 0) {
    const caseStudiesList = kbItems.caseStudies.map((cs, idx) => {
      return `${idx + 1}. ${cs.customerName} (${cs.industry}): Problem - ${cs.problem} | Solution - ${cs.solution} | Results - ${cs.results}`
    }).join('\n')
    parts.push(`CUSTOMER SUCCESS STORIES:\n${caseStudiesList}`)
  }

  if (kbItems.metrics && kbItems.metrics.length > 0) {
    const metricsList = kbItems.metrics.map(m => m.description).join(', ')
    parts.push(`KEY METRICS: ${metricsList}`)
  }

  if (kbItems.recentNews && kbItems.recentNews.length > 0) {
    const newsList = kbItems.recentNews.map((n, idx) => {
      return `${idx + 1}. [${n.date}] ${n.headline}: ${n.details}`
    }).join('\n')
    parts.push(`RECENT NEWS & MILESTONES:\n${newsList}`)
  }

  if (kbItems.contentAssets && kbItems.contentAssets.length > 0) {
    const assetsList = kbItems.contentAssets.map((a, idx) => {
      return `${idx + 1}. [${a.type.toUpperCase()}] ${a.title}: ${a.summary}${a.url ? ` | URL: ${a.url}` : ''}`
    }).join('\n')
    parts.push(`CONTENT ASSETS TO REFERENCE:\n${assetsList}`)
  }

  return parts.length > 0 ? parts.join('\n\n') : ''
}

function formatTargetAudienceForPrompt(brandDna: BrandDNA, fallbackAudience?: string): string {
  if (brandDna.targetAudience) {
    const fields = brandDna.targetAudience;
    const parts: string[] = [];
    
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
    if (fields.interests && fields.interests.length > 0) {
      parts.push(`Interests: ${fields.interests.join(', ')}`);
    }
    if (fields.lifestyle && fields.lifestyle.length > 0) {
      parts.push(`Lifestyle: ${fields.lifestyle.join(', ')}`);
    }
    if (fields.painPoints) {
      parts.push(`Pain Points: ${fields.painPoints}`);
    }
    if (fields.goals) {
      parts.push(`Goals: ${fields.goals}`);
    }
    if (fields.buyingMotivations && fields.buyingMotivations.length > 0) {
      parts.push(`Buying Motivations: ${fields.buyingMotivations.join(', ')}`);
    }
    if (fields.decisionStyle && fields.decisionStyle.length > 0) {
      parts.push(`Decision Style: ${fields.decisionStyle.join(', ')}`);
    }
    if (fields.favoritePlatforms && fields.favoritePlatforms.length > 0) {
      parts.push(`Platforms: ${fields.favoritePlatforms.join(', ')}`);
    }
    if (fields.influencers) {
      parts.push(`Influencers: ${fields.influencers}`);
    }
    if (fields.brandPerception && fields.brandPerception.length > 0) {
      parts.push(`Brand Perception: ${fields.brandPerception.join(', ')}`);
    }
    
    return parts.length > 0 ? parts.join('; ') : (fallbackAudience || 'general audience');
  }
  
  return fallbackAudience || 'general audience';
}

function getPlatformOptimizationGuidelines(platform: string, platformGuidelines?: {
  toneOfVoice?: string[];
  postStructure?: string[];
  contentLength?: string;
  includeHashtags?: string;
}): {
  toneOfVoice?: string;
  length?: string;
  includeHashtags?: string;
  platformSpecificNotes?: string;
} {
  const platformNotes: Record<string, string> = {
    x: 'Keep it concise (280 characters max), use hashtags strategically, engage with trending topics when relevant',
    linkedin: 'Professional tone, longer form content welcome, focus on value and insights, use hashtags sparingly',
    facebook: 'Conversational and friendly, encourage engagement, use hashtags moderately',
    threads: 'Similar to Instagram, visual-first thinking, concise but engaging',
    instagram: 'Visual-first, use hashtags liberally (5-10), emoji-friendly, concise captions',
    pinterest: 'Descriptive and keyword-rich, focus on searchability, use hashtags strategically',
    reddit: 'Authentic and community-focused, avoid overly promotional tone, follow subreddit rules',
    youtube: 'Engaging descriptions, use keywords for SEO, include call-to-action',
    tiktok: 'Trendy and engaging, use trending hashtags, keep it fun and authentic',
  };

  return {
    toneOfVoice: platformGuidelines?.toneOfVoice?.[0],
    length: platformGuidelines?.contentLength,
    includeHashtags: platformGuidelines?.includeHashtags,
    platformSpecificNotes: platformNotes[platform.toLowerCase()] || '',
  };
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
      platforms, // Array of platform names
      platformGuidelines, // Record<string, PlatformGuidelines>
      theme,
    } = body;

    if (!workspaceId || !brandName || !platforms || !Array.isArray(platforms) || platforms.length === 0) {
      return NextResponse.json(
        { error: 'workspaceId, brandName, and platforms array are required' },
        { status: 400 }
      );
    }

    // Fetch brand DNA
    const brandDnaQuery = await adminDb
      .collection('brand_dna')
      .where('workspaceId', '==', workspaceId)
      .limit(1)
      .get();

    if (brandDnaQuery.empty) {
      return NextResponse.json(
        { error: 'Brand DNA not found' },
        { status: 404 }
      );
    }

    const brandDna = brandDnaQuery.docs[0].data() as BrandDNA;
    
    if (brandDna.brandIdentity?.brandName !== brandName) {
      return NextResponse.json(
        { error: 'Brand name mismatch' },
        { status: 404 }
      );
    }

    // Retrieve relevant knowledge base items
    const relevantKBItems = await retrieveRelevantKnowledgeBase(workspaceId, {
      theme: contentTheme || theme,
      primaryPurpose,
      contentTheme,
      campaignDescription: campaign?.description,
    });

    const businessContext = formatBusinessContextForPrompt(relevantKBItems);

    // Build platform-specific optimization instructions
    const platformInstructions = platforms.map((platform: string) => {
      const guidelines = platformGuidelines?.[platform.toLowerCase()];
      const optimization = getPlatformOptimizationGuidelines(platform, guidelines);
      
      return {
        platform,
        toneOfVoice: optimization.toneOfVoice || 'Match brand tone',
        length: optimization.length || 'Match original length',
        includeHashtags: optimization.includeHashtags === 'always' ? 'Yes' : optimization.includeHashtags === 'never' ? 'No' : 'When appropriate',
        notes: optimization.platformSpecificNotes,
      };
    });

    // Build combined prompt for base post + platform optimization
    const prompt = `You are a social media content creator. Generate a base post AND optimize it for multiple platforms in a single response.

BRAND PROFILE:
- Brand Name: ${brandDna.brandIdentity?.brandName || 'N/A'}
- Tagline: ${brandDna.brandIdentity?.tagline || 'N/A'}
- Mission: ${brandDna.brandIdentity?.mission || 'N/A'}
- Industry: ${brandDna.brandIdentity?.industry || 'N/A'}
- Tone of Voice: ${Array.isArray(brandDna.contentGuidelines?.toneOfVoice) ? brandDna.contentGuidelines.toneOfVoice.join(', ') : (brandDna.contentGuidelines?.toneOfVoice || 'Professional')}
- Values: ${Array.isArray(brandDna.brandIdentity?.values) ? brandDna.brandIdentity.values.join(', ') : (brandDna.brandIdentity?.values || 'N/A')}
- Target Audience: ${formatTargetAudienceForPrompt(brandDna, targetAudience)}
- Key Messages: ${brandDna.contentGuidelines?.keyMessages || 'N/A'}
- Content Themes: ${brandDna.contentGuidelines?.contentThemes || contentTheme || 'N/A'}
- Competitive Differentiators: ${brandDna.brandIdentity?.competitiveDifferentiators || 'N/A'}
${brandDna.contentGuidelines?.doNotMention ? `- DO NOT MENTION: ${brandDna.contentGuidelines.doNotMention}` : ''}
${brandDna.brandIdentity?.website ? `- Website: ${brandDna.brandIdentity.website}` : ''}

${businessContext ? `KNOWLEDGE BASE CONTEXT (RAG-RETRIEVED RELEVANT DATA - USE THIS REAL DATA TO GROUND YOUR CONTENT):
${businessContext}

CRITICAL INSTRUCTIONS FOR USING KNOWLEDGE BASE DATA:
- These items were specifically selected because they are RELEVANT to this post's theme and purpose
- You MUST reference specific products, customer stories, metrics, or news from the Knowledge Base Context above
- Use REAL names, facts, and details from the Knowledge Base - DO NOT make up or fabricate information
- When the theme is "Customer Stories" or "Case Studies", prioritize using the actual customer success stories listed above
- When the theme is "Product Education", reference the specific products/services listed above
- When the purpose is to "Educate", use concrete metrics and facts from the Knowledge Base
- Ground your content in these real examples to make it credible and authentic

` : ''}

CAMPAIGN:
- Name: ${campaign?.name || 'General Content'}
- Description: ${campaign?.description || 'N/A'}
- Target Audience: ${targetAudience || 'N/A'}
- Theme: ${contentTheme || theme || 'N/A'}

POST REQUIREMENTS:
${postStructure && postStructure.trim() ? `- Post Structure: ${postStructure} (follow this structure exactly)` : ''}
${primaryPurpose && primaryPurpose.trim() ? `- Primary Purpose: ${primaryPurpose} (this post should ${primaryPurpose.toLowerCase()} the audience)` : ''}
${toneOfVoice && toneOfVoice.trim() ? `- Tone of Voice: ${toneOfVoice} (use this specific tone throughout)` : `- Match the brand's tone (${Array.isArray(brandDna.contentGuidelines?.toneOfVoice) ? brandDna.contentGuidelines.toneOfVoice.join(', ') : (brandDna.contentGuidelines?.toneOfVoice || 'Professional')})`}
${length && length.trim() ? `- Length: ${length} (strictly adhere to this length requirement)` : '- Keep it concise and engaging (ideal for social media)'}
${contentTheme && contentTheme.trim() ? `- Content Theme: ${contentTheme} (focus on this theme)` : ''}
- Make this post UNIQUE and DIFFERENT from others in the campaign
- Match the brand's values (${Array.isArray(brandDna.brandIdentity?.values) ? brandDna.brandIdentity.values.join(', ') : (brandDna.brandIdentity?.values || 'N/A')})
${businessContext ? '- CRITICAL: The Knowledge Base Context above contains RAG-retrieved relevant data. You MUST use this real data to ground your content. Reference specific products, customer stories, metrics, or news from that section. DO NOT make up or fabricate information - only use what is provided in the Knowledge Base Context.' : ''}
${includeHashtags === 'never' ? '- DO NOT include any hashtags in this post' : includeHashtags === 'always' ? '- MUST include relevant hashtags at the end of the post' : '- Include relevant hashtags if appropriate'}
- IMPORTANT: Write a COMPLETE, FINISHED post - do not cut off mid-sentence
- Complete all thoughts and ideas - never truncate the message
- Write a full, coherent post from start to finish
- DO NOT include explanations, preambles, or meta-commentary
- DO NOT include placeholder links like "[Link to...]"
- CRITICAL: DO NOT use any markdown formatting (no **bold**, *italic*, __underline__, etc.)
- Social media platforms do not support rich text formatting - use plain text only
- If you want to emphasize text, use capitalization, spacing, or punctuation instead of markdown

PLATFORMS TO OPTIMIZE FOR:
${platformInstructions.map((p, idx) => `
${idx + 1}. ${p.platform.toUpperCase()}:
   - Tone: ${p.toneOfVoice}
   - Length: ${p.length}
   - Hashtags: ${p.includeHashtags}
   - Platform Notes: ${p.notes}
`).join('')}

CRITICAL REQUIREMENTS:
1. First, generate a BASE POST that captures the core message and intent
2. Then, optimize that base post for EACH platform listed above
3. Maintain the core message and intent across all platform versions
4. Adapt tone, length, and style to match each platform's best practices
5. Each platform version should feel native to that platform
6. Keep hashtag usage appropriate for each platform
7. DO NOT change the fundamental message or key points between platforms
8. DO NOT use markdown formatting (no **bold**, *italic*, etc.)
9. Return ONLY valid JSON with no extra text, comments, or markdown

Return a JSON object with this exact structure:
{
  "basePost": "The base post text that captures the core message...",
  "platforms": {
    "linkedin": "optimized text for LinkedIn...",
    "x": "optimized text for X...",
    "facebook": "optimized text for Facebook...",
    ...
  }
}

Generate the base post and optimized versions for ALL platforms listed above:`;

    // Initialize Gemini model
    const model = vertexAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
    });

    // Use retry logic with improved backoff for rate limiting
    const result = await retryWithBackoff(
      async () => {
        return await model.generateContent({
          contents: [{
            role: 'user',
            parts: [{ text: prompt }]
          }],
          generationConfig: {
            temperature: 0.8,
            maxOutputTokens: 8192,
            topP: 0.95,
            topK: 40,
            responseMimeType: 'application/json',
          },
        });
      },
      {
        maxRetries: 5, // Increased retries
        initialDelayMs: 5000, // Start with 5 second delay
        maxDelayMs: 60000, // Max 60 seconds between retries
        backoffMultiplier: 2.5, // More aggressive backoff
        retryableErrors: (error: unknown) => {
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

    const response = result.response;
    const generatedText = response.candidates?.[0]?.content?.parts?.[0]?.text || '';

    if (!generatedText) {
      throw new Error('No response from Gemini API');
    }

    // Parse JSON response
    let parsed: {
      basePost?: string;
      platforms?: Record<string, string>;
    } = {};

    try {
      let jsonText = generatedText.trim();
      jsonText = jsonText.replace(/```json\s*/gi, '').replace(/```\s*$/g, '').trim();
      const jsonMatch = jsonText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        jsonText = jsonMatch[0];
      }
      
      // Fix trailing commas
      jsonText = jsonText.replace(/,(\s*[}\]])/g, '$1');
      
      parsed = JSON.parse(jsonText);
    } catch (parseError) {
      console.error('Failed to parse combined response:', parseError);
      console.error('Raw response:', generatedText.substring(0, 500));
      throw new Error('Failed to parse response from Gemini API');
    }

    // Extract base post and platform texts
    const basePost = parsed.basePost || '';
    const platformTexts: Record<string, string> = {};

    if (parsed.platforms && typeof parsed.platforms === 'object') {
      Object.keys(parsed.platforms).forEach(key => {
        platformTexts[key.toLowerCase()] = parsed.platforms![key];
      });
    }

    // Validate that we have optimized text for all requested platforms
    const missingPlatforms = platforms.filter((p: string) => !platformTexts[p.toLowerCase()]);
    if (missingPlatforms.length > 0) {
      console.warn(`Missing optimized text for platforms: ${missingPlatforms.join(', ')}`);
      // Use base post as fallback for missing platforms
      missingPlatforms.forEach((p: string) => {
        platformTexts[p.toLowerCase()] = basePost;
      });
    }

    // Extract token usage
    const usageMetadata = response.usageMetadata;
    const tokenUsage = {
      promptTokens: usageMetadata?.promptTokenCount || 0,
      outputTokens: usageMetadata?.candidatesTokenCount || 0,
      totalTokens: usageMetadata?.totalTokenCount || (usageMetadata?.promptTokenCount || 0) + (usageMetadata?.candidatesTokenCount || 0),
      creditsUsed: 0,
    };

    // Calculate AI credits
    const { calculateCreditsFromTokens } = await import('@/lib/ai-credits');
    tokenUsage.creditsUsed = calculateCreditsFromTokens(tokenUsage.promptTokens, tokenUsage.outputTokens);

    console.log('Combined generation and optimization completed:', {
      platforms: Object.keys(platformTexts),
      tokenUsage,
    });

    return NextResponse.json({
      success: true,
      basePost,
      optimizedTexts: platformTexts,
      tokenUsage,
    });

  } catch (error) {
    console.error('Error in combined generation and optimization:', error);
    return NextResponse.json({
      error: 'Failed to generate and optimize post',
      details: error instanceof Error ? error.message : String(error),
    }, { status: 500 });
  }
}



