import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getAdminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { SamplePostGenerationPayload } from '@/services/cloud-tasks-service';
import { BrandDNA, resolveBilingualArray, resolveBilingualString } from '@/types/database';
import {
  getVertexAIModel,
  executeWithRetry,
  TEXT_MODEL,
  buildBaseSystemInstruction,
} from '@/lib/ai/shared-helpers';
import { PLATFORM_RULES } from '@/lib/platforms/common/platform-rules';
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';

const adminDb = getAdminDb();

/** Platforms that only support video content — skip for text-based sample posts */
const VIDEO_ONLY_PLATFORMS = ['tiktok', 'youtube'];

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

/**
 * Verify request is from Cloud Tasks
 */
function verifyCloudTasksRequest(): boolean {
  const headersList = headers();
  const taskName = headersList.get('X-CloudTasks-TaskName');
  const queueName = headersList.get('X-CloudTasks-QueueName');
  return !!(taskName && queueName);
}

export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  const { workspaceId } = params;

  try {
    // Verify Cloud Tasks request
    if (!verifyCloudTasksRequest()) {
      console.error('[Generate Sample Posts Task] Invalid Cloud Tasks request');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const payload: SamplePostGenerationPayload = await request.json();
    const { userId, language } = payload;
    const lang = language || 'en';

    console.log(`[Generate Sample Posts Task] Starting for workspace ${workspaceId}`);

    // Fetch connected social accounts and filter out video-only platforms
    const accountsSnap = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('isActive', '==', true)
      .get();

    const allPlatforms = Array.from(new Set(accountsSnap.docs.map(d => d.data().platform as string)));
    const textPlatforms = allPlatforms.filter(p => !VIDEO_ONLY_PLATFORMS.includes(p));

    if (textPlatforms.length === 0) {
      console.log(`[Generate Sample Posts Task] No text-based platforms connected for workspace ${workspaceId}, skipping`);
      return NextResponse.json({ success: true, skipped: true, reason: 'No text-based platforms' });
    }

    // Fetch brand DNA
    const brandDnaDoc = await adminDb.collection('brand_dna').doc(workspaceId).get();
    if (!brandDnaDoc.exists) {
      console.log(`[Generate Sample Posts Task] Brand DNA not found for workspace ${workspaceId}, skipping`);
      return NextResponse.json({ success: true, skipped: true, reason: 'Brand DNA not found' });
    }

    const brandDna = brandDnaDoc.data() as BrandDNA;

    // Fetch workspace for additional context
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    const workspaceData = workspaceDoc.exists ? workspaceDoc.data() : null;
    const workspaceDescription = workspaceData?.description || '';

    // Resolve brand fields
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

    // Build brand context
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

    // Build platform context (text platforms only)
    const platformContext = textPlatforms.map(p => {
      const rules = PLATFORM_RULES[p];
      const limits = PLATFORM_TEXT_LIMITS[p as keyof typeof PLATFORM_TEXT_LIMITS];
      if (!rules) return `- ${p}`;
      return `- ${p}: ${rules.tone}. ${rules.tips}${limits ? ` (max ~${limits} chars)` : ''}`;
    }).join('\n');

    // Get connected account details for text platforms (used by SamplePostsPreview component)
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const connectedAccounts = textPlatforms.map(platform => {
      const accountDoc = accountsSnap.docs.find(d => d.data().platform === platform);
      if (!accountDoc) return null;
      const data = accountDoc.data();
      return {
        platform: data.platform as string,
        accountName: data.accountName as string,
        profileImageUrl: (data.profileImageUrl as string) || '',
      };
    }).filter(Boolean) as Array<{ platform: string; accountName: string; profileImageUrl: string }>;

    // Generate posts
    const systemInstruction = buildBaseSystemInstruction({
      includeKnowledgeApproach: true,
    });

    const generatePost = async (config: SamplePostConfig) => {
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
- The post must work well across: ${textPlatforms.join(', ')}.
- CRITICAL LENGTH RULE: The ENTIRE post must be between 150 and 400 characters total. Count carefully. Do NOT exceed 400 characters. The post MUST end with a complete sentence and proper punctuation (period, exclamation mark, or question mark). NEVER cut off mid-sentence.
- ${lang === 'es' ? 'Write the post in Spanish.' : 'Write the post in English.'}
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
      // Ensure text ends at a complete sentence
      if (text && !/[.!?]$/.test(text)) {
        const lastSentenceEnd = Math.max(text.lastIndexOf('.'), text.lastIndexOf('!'), text.lastIndexOf('?'));
        if (lastSentenceEnd > text.length * 0.5) {
          text = text.substring(0, lastSentenceEnd + 1);
        }
      }
      return { text, goal: config.goal };
    };

    // Generate 3 posts in parallel
    const results = await Promise.allSettled(
      SAMPLE_POST_CONFIGS.map((config) => generatePost(config))
    );

    // Save successful posts as drafts
    const postsCollection = adminDb.collection('posts');
    let savedCount = 0;

    for (const result of results) {
      if (result.status === 'fulfilled' && result.value.text) {
        const postData = {
          workspaceId,
          ownerId: userId,
          content: {
            text: result.value.text,
          },
          scheduledFor: null,
          platforms: textPlatforms,
          status: 'draft',
          platformTexts: {},
          optimizePerPlatform: false,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          createdBy: userId,
          updatedBy: userId,
          goal: result.value.goal,
          postFocus: result.value.goal,
          source: 'onboarding_sample',
        };

        await postsCollection.add(postData);
        savedCount++;
      }
    }

    console.log(`[Generate Sample Posts Task] Generated ${savedCount} posts for workspace ${workspaceId}`);

    return NextResponse.json({
      success: true,
      postsGenerated: savedCount,
    });
  } catch (error) {
    console.error('[Generate Sample Posts Task] Error:', error);
    return NextResponse.json(
      { error: 'Failed to generate sample posts' },
      { status: 500 }
    );
  }
}
