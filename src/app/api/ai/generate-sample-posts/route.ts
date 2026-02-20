import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuth } from '@/lib/api-auth';
import { BrandDNA, resolveBilingualArray, resolveBilingualString } from '@/types/database';
import {
  getVertexAIModel,
  executeWithRetry,
  TEXT_MODEL,
  buildBaseSystemInstruction,
} from '@/lib/ai/shared-helpers';
import { PLATFORM_RULES } from '@/lib/platforms/common/platform-rules';
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';
import { FieldValue } from 'firebase-admin/firestore';

const adminDb = getAdminDb();

interface SamplePostConfig {
  goal: string;
  promptTheme: string;
}

const SAMPLE_POST_CONFIGS: SamplePostConfig[] = [
  {
    goal: 'Introduce the brand',
    promptTheme: 'Write a compelling introductory post. Use the brand\'s actual name, website, tagline, and mission. Explain what makes this brand unique and why the target audience should follow. Reference real brand details — do NOT be generic.',
  },
  {
    goal: 'Share value & expertise',
    promptTheme: 'Share a valuable tip, insight, or piece of expertise directly related to the brand\'s industry and offerings. Use the brand\'s content themes and key messages as inspiration. Make it actionable and demonstrate real authority in the field.',
  },
  {
    goal: 'Engage the audience',
    promptTheme: 'Write an engaging post that sparks conversation with the target audience. Reference the brand\'s industry, products, or services. Ask a relevant question or share a bold take that invites discussion. Make it feel personal and authentic to the brand voice.',
  },
];

export async function POST(request: NextRequest) {
  try {
    const auth = await verifyAuth(request);

    const body = await request.json();
    const { workspaceId, language, platforms } = body as {
      workspaceId: string;
      language?: string;
      platforms: string[];
    };

    if (!workspaceId || !platforms || platforms.length === 0) {
      return NextResponse.json(
        { error: 'Missing required fields: workspaceId, platforms' },
        { status: 400 }
      );
    }

    // Fetch brand DNA
    const brandDnaDoc = await adminDb.collection('brand_dna').doc(workspaceId).get();
    if (!brandDnaDoc.exists) {
      return NextResponse.json(
        { error: 'Brand DNA not found for this workspace' },
        { status: 404 }
      );
    }

    const brandDna = brandDnaDoc.data() as BrandDNA;
    const lang = language || 'en';

    // Fetch workspace for additional context (name, description)
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    const workspaceData = workspaceDoc.exists ? workspaceDoc.data() : null;
    const workspaceDescription = workspaceData?.description || '';

    // Resolve all available brand fields
    const brandName = brandDna.brandIdentity?.brandName || workspaceData?.name || 'Our Brand';
    const website = brandDna.brandIdentity?.website || '';
    const mainGoals = resolveBilingualArray(brandDna.contentGuidelines?.mainGoals, lang);
    const toneOfVoice = resolveBilingualArray(brandDna.contentGuidelines?.toneOfVoice, lang);
    const targetAudience = resolveBilingualArray(brandDna.contentGuidelines?.targetAudience, lang);
    const additionalGuidance = resolveBilingualString(brandDna.contentGuidelines?.additionalGuidance, lang);
    const keyMessages = brandDna.contentGuidelines?.keyMessages || '';
    const contentThemes = brandDna.contentGuidelines?.contentThemes || '';
    const contentPurpose = brandDna.contentGuidelines?.contentPurpose || [];
    const includeHashtags = brandDna.contentGuidelines?.includeHashtags || '';
    const includeEmojis = brandDna.contentGuidelines?.includeEmojis || '';

    // Build comprehensive brand context for the prompt
    const brandContext = [
      `Brand Name: ${brandName}`,
      website ? `Website: ${website}` : '',
      workspaceDescription ? `Brand Description: ${workspaceDescription}` : '',
      mainGoals.length > 0 ? `Main Goals: ${mainGoals.join(', ')}` : '',
      toneOfVoice.length > 0 ? `Tone of Voice: ${toneOfVoice.join(', ')}` : '',
      targetAudience.length > 0 ? `Target Audience: ${targetAudience.join(', ')}` : '',
      keyMessages ? `Key Messages: ${keyMessages}` : '',
      contentThemes ? `Content Themes: ${contentThemes}` : '',
      contentPurpose.length > 0 ? `Content Purpose: ${contentPurpose.join(', ')}` : '',
      additionalGuidance ? `Additional Guidelines: ${additionalGuidance}` : '',
      includeHashtags ? `Hashtags: ${includeHashtags}` : '',
      includeEmojis ? `Emojis: ${includeEmojis}` : '',
    ].filter(Boolean).join('\n');

    // Build platform context
    const platformContext = platforms.map(p => {
      const rules = PLATFORM_RULES[p];
      const limits = PLATFORM_TEXT_LIMITS[p as keyof typeof PLATFORM_TEXT_LIMITS];
      if (!rules) return `- ${p}`;
      return `- ${p}: ${rules.tone}. ${rules.tips}${limits ? ` (max ~${limits} chars)` : ''}`;
    }).join('\n');

    // Fetch connected account IDs for this workspace to assign to posts
    const accountsSnap = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('isActive', '==', true)
      .get();

    const connectedAccounts = platforms.map(platform => {
      const accountDoc = accountsSnap.docs.find(d => d.data().platform === platform);
      if (!accountDoc) return null;
      const data = accountDoc.data();
      return {
        platform: data.platform as string,
        accountName: data.accountName as string,
        profileImageUrl: (data.profileImageUrl as string) || '',
      };
    }).filter(Boolean) as Array<{ platform: string; accountName: string; profileImageUrl: string }>;

    // Generate posts in parallel
    const systemInstruction = buildBaseSystemInstruction({
      includeKnowledgeApproach: true,
    });

    const generatePost = async (config: SamplePostConfig, index: number) => {
      const model = getVertexAIModel(TEXT_MODEL, systemInstruction);

      const prompt = `You are creating a sample social media post for the brand "${brandName}".

=== BRAND DATA (USE ALL OF THIS) ===
${brandContext}

=== TARGET PLATFORMS ===
${platformContext}

=== TASK ===
Goal: ${config.goal}
${config.promptTheme}

=== RULES ===
- You MUST use the brand's actual data above (name, tagline, goals, audience, themes, key messages). Do NOT write generic content.
- Match the brand's tone of voice exactly.
- The post should feel like it was written by someone who deeply knows this brand.
- The post must work well across: ${platforms.join(', ')}.
- CRITICAL LENGTH RULE: The ENTIRE post must be between 150 and 400 characters total. Count carefully. Do NOT exceed 400 characters. The post MUST end with a complete sentence and proper punctuation (period, exclamation mark, or question mark). NEVER cut off mid-sentence.
- ${language === 'es' ? 'Write the post in Spanish.' : 'Write the post in English.'}
- Output ONLY the post text, nothing else. No markdown formatting (no *bold*, no _italic_, no **text**), no labels, no quotes, no hashtags unless the brand guidelines specify them.`;

      const result = await executeWithRetry(async () => {
        const response = await model.generateContent({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 1024,
            topP: 0.9,
          },
        });
        return response.response;
      });

      let text = result.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
      // Ensure text ends at a complete sentence if it was cut off
      if (text && !/[.!?]$/.test(text)) {
        const lastSentenceEnd = Math.max(text.lastIndexOf('.'), text.lastIndexOf('!'), text.lastIndexOf('?'));
        if (lastSentenceEnd > text.length * 0.5) {
          text = text.substring(0, lastSentenceEnd + 1);
        }
      }
      return { text, goal: config.goal, index };
    };

    // Generate 3 posts in parallel
    const results = await Promise.allSettled(
      SAMPLE_POST_CONFIGS.map((config, i) => generatePost(config, i))
    );

    // Collect successful posts
    const generatedPosts: Array<{
      id: string;
      text: string;
      goal: string;
      platforms: string[];
      accounts: Array<{ platform: string; accountName: string; profileImageUrl: string }>;
    }> = [];

    const postsCollection = adminDb.collection('posts');

    for (const result of results) {
      if (result.status === 'fulfilled' && result.value.text) {
        const postData = {
          workspaceId,
          ownerId: auth.userId,
          content: {
            text: result.value.text,
          },
          scheduledFor: null,
          platforms,
          status: 'draft',
          platformTexts: {},
          optimizePerPlatform: false,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          createdBy: auth.userId,
          updatedBy: auth.userId,
          goal: result.value.goal,
          postFocus: result.value.goal,
          source: 'onboarding_sample',
        };

        const docRef = await postsCollection.add(postData);
        generatedPosts.push({
          id: docRef.id,
          text: result.value.text,
          goal: result.value.goal,
          platforms,
          accounts: connectedAccounts,
        });
      }
    }

    if (generatedPosts.length === 0) {
      return NextResponse.json(
        { error: 'Failed to generate any sample posts' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      posts: generatedPosts,
    });
  } catch (error) {
    console.error('[Generate Sample Posts] Error:', error);

    if (error instanceof Error) {
      if (error.message.includes('UNAUTHORIZED')) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
    }

    return NextResponse.json(
      { error: 'Failed to generate sample posts' },
      { status: 500 }
    );
  }
}
