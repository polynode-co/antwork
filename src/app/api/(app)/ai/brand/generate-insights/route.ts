/**
 * Brand Insights Generation API
 * 
 * Analyzes extracted brand data and generates AI-powered personality insights
 * and recommendations using Gemini API.
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { VertexAI } from '@google-cloud/vertexai';

// Initialize Vertex AI for Gemini API
const PROJECT_ID = process.env.NEXT_PUBLIC_PROJECT_ID || 'antwork-app-dev-01';
const vertexAI = new VertexAI({
  project: PROJECT_ID,
  location: 'global',
  apiEndpoint: 'aiplatform.googleapis.com',
});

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
}

interface BrandData {
  brandName?: string;
  brandType?: 'personal' | 'business';
  industry?: string;
  tagline?: string;
  mission?: string;
  values?: string[];
  tone?: string;
  energy?: string;
  competitiveDifferentiators?: string;
}

interface TargetAudienceData {
  demographics?: {
    ageRange?: string;
    gender?: string;
    location?: string;
    occupation?: string;
    incomeLevel?: string;
  };
  psychographics?: {
    interests?: string[];
    values?: string[];
    lifestyle?: string;
    painPoints?: string[];
  };
  goals?: string[];
  challenges?: string[];
}

interface InsightRequestBody {
  branding?: BrandingInfo;
  brandData?: BrandData;
  targetAudience?: TargetAudienceData;
}

interface InsightResponse {
  personality: string;
  toneDescription: string;
  visualIdentity: string;
  audienceInsight: string;
  recommendations: string[];
}

/**
 * Generate AI insights from extracted brand data
 */
async function generateBrandInsights(data: InsightRequestBody): Promise<InsightResponse> {
  try {
    // Build a comprehensive prompt with all extracted data
    const prompt = buildInsightPrompt(data);
    
    console.log('[AI Insights] Generating insights with Gemini...');
    
    const model = vertexAI.getGenerativeModel({
      model: 'gemini-3-flash-preview',
    });
    
    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.7, // Balanced creativity
        maxOutputTokens: 2048,
        topP: 0.95,
        topK: 40,
      },
    });
    
    const response = result.response;
    const candidate = response.candidates?.[0];
    const generatedText = candidate?.content?.parts?.[0]?.text || '';
    
    if (!generatedText) {
      throw new Error('No insights generated from Gemini API');
    }
    
    console.log('[AI Insights] Successfully generated insights');
    
    // Parse the JSON response
    const insights = parseInsightsFromResponse(generatedText);
    
    return insights;
  } catch (error) {
    console.error('[AI Insights] Error generating insights:', error);
    throw error;
  }
}

/**
 * Build a comprehensive prompt from extracted brand data
 */
function buildInsightPrompt(data: InsightRequestBody): string {
  const sections: string[] = [
    'You are a brand strategist analyzing a newly extracted brand profile. Generate insightful, actionable analysis in JSON format.',
    '',
    'EXTRACTED BRAND DATA:',
    '',
  ];
  
  // Add branding info
  if (data.branding) {
    sections.push('VISUAL IDENTITY:');
    if (data.branding.logo) {
      sections.push(`- Logo: Present`);
    }
    if (data.branding.colors) {
      const colors = Object.entries(data.branding.colors)
        .filter(([, value]) => value)
        .map(([key, value]) => `${key}: ${value}`)
        .join(', ');
      if (colors) {
        sections.push(`- Colors: ${colors}`);
      }
    }
    if (data.branding.fonts && data.branding.fonts.length > 0) {
      const fonts = data.branding.fonts.map(f => f.family).join(', ');
      sections.push(`- Fonts: ${fonts}`);
    }
    sections.push('');
  }
  
  // Add brand data
  if (data.brandData) {
    sections.push('BRAND PROFILE:');
    if (data.brandData.brandName) {
      sections.push(`- Brand Name: ${data.brandData.brandName}`);
    }
    if (data.brandData.industry) {
      sections.push(`- Industry: ${data.brandData.industry}`);
    }
    if (data.brandData.tagline) {
      sections.push(`- Tagline: ${data.brandData.tagline}`);
    }
    if (data.brandData.mission) {
      sections.push(`- Mission: ${data.brandData.mission}`);
    }
    if (data.brandData.tone) {
      sections.push(`- Tone: ${data.brandData.tone}`);
    }
    if (data.brandData.energy) {
      sections.push(`- Energy: ${data.brandData.energy}`);
    }
    if (data.brandData.values && data.brandData.values.length > 0) {
      sections.push(`- Values: ${data.brandData.values.join(', ')}`);
    }
    if (data.brandData.competitiveDifferentiators) {
      sections.push(`- Differentiators: ${data.brandData.competitiveDifferentiators}`);
    }
    sections.push('');
  }
  
  // Add target audience
  if (data.targetAudience) {
    sections.push('TARGET AUDIENCE:');
    if (data.targetAudience.demographics) {
      const demo = data.targetAudience.demographics;
      const demoStr = Object.entries(demo)
        .filter(([, value]) => value)
        .map(([key, value]) => `${key}: ${value}`)
        .join(', ');
      if (demoStr) {
        sections.push(`- Demographics: ${demoStr}`);
      }
    }
    if (data.targetAudience.psychographics?.interests && data.targetAudience.psychographics.interests.length > 0) {
      sections.push(`- Interests: ${data.targetAudience.psychographics.interests.join(', ')}`);
    }
    if (data.targetAudience.psychographics?.painPoints && data.targetAudience.psychographics.painPoints.length > 0) {
      sections.push(`- Pain Points: ${data.targetAudience.psychographics.painPoints.join(', ')}`);
    }
    sections.push('');
  }
  
  // Add instructions
  sections.push('TASK:');
  sections.push('Analyze this brand profile and generate insights in the following JSON format:');
  sections.push('');
  sections.push('{');
  sections.push('  "personality": "A 2-3 sentence description of the brand\'s personality and character. Be specific and vivid (e.g., \'Your brand feels modern, energetic, and approachable. It exudes confidence while remaining accessible.\')",');
  sections.push('  "toneDescription": "A 1-2 sentence description of how the brand communicates and its voice",');
  sections.push('  "visualIdentity": "A 1-2 sentence analysis of the visual elements (colors, fonts, logo style)",');
  sections.push('  "audienceInsight": "A 1-2 sentence insight about the target audience and their relationship to the brand",');
  sections.push('  "recommendations": ["3-5 actionable recommendations for strengthening the brand"]');
  sections.push('}');
  sections.push('');
  sections.push('IMPORTANT:');
  sections.push('- Return ONLY the JSON object, no markdown formatting or code blocks');
  sections.push('- Be specific and insightful based on the actual data provided');
  sections.push('- If some data is missing, focus on what IS available');
  sections.push('- Keep personality description engaging and memorable');
  sections.push('- Make recommendations actionable and specific to this brand');
  
  return sections.join('\n');
}

/**
 * Parse insights from Gemini response
 */
function parseInsightsFromResponse(text: string): InsightResponse {
  try {
    // Remove markdown code blocks if present
    let cleanText = text.trim();
    if (cleanText.startsWith('```json')) {
      cleanText = cleanText.replace(/```json\n?/g, '').replace(/```\n?$/g, '');
    } else if (cleanText.startsWith('```')) {
      cleanText = cleanText.replace(/```\n?/g, '');
    }
    
    const parsed = JSON.parse(cleanText);
    
    // Validate required fields
    if (!parsed.personality || !parsed.toneDescription) {
      throw new Error('Missing required fields in insights response');
    }
    
    return {
      personality: parsed.personality || 'This brand has a unique identity waiting to be fully discovered.',
      toneDescription: parsed.toneDescription || 'The brand communicates with authenticity and purpose.',
      visualIdentity: parsed.visualIdentity || 'The visual elements create a distinctive brand presence.',
      audienceInsight: parsed.audienceInsight || 'The brand connects with its audience in meaningful ways.',
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [
        'Develop a consistent brand voice across all channels',
        'Create a comprehensive brand style guide',
        'Engage regularly with your target audience'
      ],
    };
  } catch (error) {
    console.error('[AI Insights] Error parsing insights response:', error);
    console.error('[AI Insights] Raw response:', text);
    
    // Return default insights if parsing fails
    return {
      personality: 'Your brand has been extracted and is ready for review. Each element contributes to your unique identity.',
      toneDescription: 'The brand communicates with a distinctive voice that resonates with its audience.',
      visualIdentity: 'The visual elements work together to create a cohesive brand presence.',
      audienceInsight: 'Your brand connects with people who value authenticity and quality.',
      recommendations: [
        'Review and refine your brand messaging',
        'Ensure visual consistency across all touchpoints',
        'Develop content that speaks to your audience\'s needs',
        'Monitor brand perception and gather feedback',
        'Create a brand guidelines document for future reference',
      ],
    };
  }
}

export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response
    }

    const body = await request.json() as InsightRequestBody;
    
    // Validate that we have some data to analyze
    const hasData = body.branding || body.brandData || body.targetAudience;
    if (!hasData) {
      return NextResponse.json(
        { error: 'No brand data provided for analysis' },
        { status: 400 }
      );
    }

    console.log('🔮 Generating AI insights for extracted brand data');

    // Generate insights
    const insights = await generateBrandInsights(body);

    console.log('✅ AI insights generated successfully');

    return NextResponse.json({
      success: true,
      insights,
    });
  } catch (error) {
    console.error('Error generating AI insights:', error);
    
    return NextResponse.json(
      { 
        error: 'Failed to generate AI insights',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

