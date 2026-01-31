import { NextRequest, NextResponse } from 'next/server';
import { getVertexAIModel, TEXT_MODEL } from '@/lib/ai/shared-helpers';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';

const adminDb = getAdminDb();
const RATE_LIMIT = 3; // 3 free requests per day

async function checkRateLimit(userId: string): Promise<{ allowed: boolean; remaining: number; resetTime: number }> {
  const now = Date.now();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const resetTime = todayStart.getTime() + 24 * 60 * 60 * 1000; // Next midnight

  const rateLimitDoc = await adminDb
    .collection('tool_rate_limits')
    .doc(`caption_${userId}`)
    .get();

  if (!rateLimitDoc.exists || rateLimitDoc.data()?.resetTime < now) {
    // New or expired record - create fresh
    await adminDb.collection('tool_rate_limits').doc(`caption_${userId}`).set({
      count: 1,
      resetTime,
      userId,
      tool: 'caption-generator',
      lastUsed: now,
    });
    return { allowed: true, remaining: RATE_LIMIT - 1, resetTime };
  }

  const data = rateLimitDoc.data()!;
  const count = data.count || 0;

  if (count >= RATE_LIMIT) {
    return { allowed: false, remaining: 0, resetTime: data.resetTime };
  }

  // Increment count
  await adminDb.collection('tool_rate_limits').doc(`caption_${userId}`).update({
    count: count + 1,
    lastUsed: now,
  });

  return { allowed: true, remaining: RATE_LIMIT - count - 1, resetTime: data.resetTime };
}

export async function POST(request: NextRequest) {
  try {
    // Require authentication
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response (401 if not authenticated)
    }
    const userId = authResult.userId;

    // Check rate limit by userId
    const rateLimit = await checkRateLimit(userId);
    if (!rateLimit.allowed) {
      const resetDate = new Date(rateLimit.resetTime);
      return NextResponse.json(
        { 
          error: 'Rate limit exceeded',
          message: 'You have used all 3 free generations today. Upgrade to Antwork Pro for unlimited AI captions.',
          resetTime: resetDate.toISOString(),
        },
        { 
          status: 429,
          headers: {
            'X-RateLimit-Limit': RATE_LIMIT.toString(),
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': resetDate.toISOString(),
          }
        }
      );
    }

    const body = await request.json();
    const {
      topic,
      tone = 'casual',
      includeHashtags = true,
      includeEmojis = true,
      platform = 'instagram',
    } = body;

    if (!topic || topic.trim() === '') {
      return NextResponse.json(
        { error: 'Topic is required' },
        { status: 400 }
      );
    }

    // Build prompt for caption generation
    const prompt = `Generate an engaging ${platform} caption for a post about: ${topic}

Tone: ${tone}
${includeHashtags ? 'Include 5-10 relevant hashtags at the end' : 'Do not include hashtags'}
${includeEmojis ? 'Use emojis naturally throughout the caption' : 'Do not use emojis'}

Guidelines:
- Keep it authentic and conversational
- Make it engaging and relatable
- Keep it under ${platform === 'instagram' ? '2200' : '280'} characters
- Start with a hook that grabs attention
- End with a call-to-action or question
- Use line breaks for readability
- Write in plain text (no markdown formatting like ** or *)

CRITICAL: You MUST complete the entire caption. Do NOT cut off mid-sentence. Ensure the caption has a proper ending with complete sentences. The caption must be fully formed and complete.

Generate ONLY the caption text without any explanations, labels, or meta-commentary. Do not include phrases like "Here's a caption" or "Caption:". Just return the raw caption text.`;

    // Generate caption using Vertex AI
    const model = getVertexAIModel(TEXT_MODEL);

    const result = await model.generateContent({
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.9,
        maxOutputTokens: 2048, // Increased to prevent truncation
        topP: 0.95,
        topK: 40,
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
    let caption = candidate?.content?.parts?.[0]?.text || '';
    const finishReason = candidate?.finishReason;

    if (!caption) {
      throw new Error('No caption generated');
    }

    // Check if caption was truncated and try to complete it
    if (finishReason === 'MAX_TOKENS' && caption) {
      const endsWithPunctuation = caption.match(/[.!?]\s*$/);
      const endsMidSentence = !endsWithPunctuation && caption.trim().length > 0;
      
      if (endsMidSentence) {
        // Add proper ending if truncated mid-sentence
        const lastChar = caption.trim().slice(-1);
        if (!['.', '!', '?'].includes(lastChar)) {
          caption = caption.trim() + '.';
        }
      }
    }

    // Clean up formatting
    caption = caption
      .replace(/^.*?Here's a caption.*?:?\s*/i, '')
      .replace(/^.*?Caption.*?:?\s*/i, '')
      .replace(/^\*\*Caption:\*\*\s*/i, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1') // Remove bold
      .replace(/\*([^*]+)\*/g, '$1') // Remove italic
      .replace(/^#{1,6}\s+/gm, '') // Remove headers
      .trim();

    return NextResponse.json(
      {
        success: true,
        caption,
        remaining: rateLimit.remaining,
      },
      {
        headers: {
          'X-RateLimit-Limit': RATE_LIMIT.toString(),
          'X-RateLimit-Remaining': rateLimit.remaining.toString(),
          'X-RateLimit-Reset': new Date(rateLimit.resetTime).toISOString(),
        }
      }
    );

  } catch (error) {
    console.error('Error generating caption:', error);
    return NextResponse.json(
      { 
        error: 'Failed to generate caption',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}
