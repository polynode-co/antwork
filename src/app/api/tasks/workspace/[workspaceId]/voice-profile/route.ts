import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp, type DocumentReference } from 'firebase-admin/firestore';
import { VertexAI, HarmCategory, HarmBlockThreshold } from '@google-cloud/vertexai';
import type { VoiceProfileTaskPayload } from '@/services/cloud-tasks-service';
import type { SocialAccount, PlatformPost } from '@/types/database';

const adminDb = getAdminDb();

const TEXT_MODEL = process.env.TEXT_MODEL || 'gemini-2.5-flash';

let vertexAIInstance: VertexAI | null = null;

function getVertexAI(): VertexAI {
  if (!vertexAIInstance) {
    const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT
      || process.env.NEXT_PUBLIC_PROJECT_ID
      || 'antwork-app-dev-01';
    vertexAIInstance = new VertexAI({
      project: PROJECT_ID,
      location: 'global',
      apiEndpoint: 'aiplatform.googleapis.com',
    });
  }
  return vertexAIInstance;
}

function verifyCloudTasksRequest(): boolean {
  const headersList = headers();
  const taskName = headersList.get('X-CloudTasks-TaskName');
  const queueName = headersList.get('X-CloudTasks-QueueName');
  return !!(taskName && queueName);
}

type FetcherModule = {
  fetchHistoricalPosts: (
    account: SocialAccount,
    options?: { maxPosts?: number; sinceDate?: Date }
  ) => Promise<PlatformPost[]>;
};

async function getFetcher(platform: string): Promise<FetcherModule | null> {
  try {
    switch (platform) {
      case 'x': return await import('@/lib/platforms/x/fetcher');
      case 'linkedin': return await import('@/lib/platforms/linkedin/fetcher');
      case 'instagram': return await import('@/lib/platforms/instagram/fetcher');
      case 'facebook': return await import('@/lib/platforms/facebook/fetcher');
      case 'threads': return await import('@/lib/platforms/threads/fetcher');
      case 'youtube': return await import('@/lib/platforms/youtube/fetcher');
      case 'pinterest': return await import('@/lib/platforms/pinterest/fetcher');
      default: return null;
    }
  } catch (error) {
    console.error(`[Voice Profile] Failed to load fetcher for ${platform}:`, error);
    return null;
  }
}

async function analyzePostsWithVertexAI(
  posts: PlatformPost[],
  platform: string,
): Promise<Record<string, unknown> | null> {
  // Build the posts text, capped at ~15,000 chars
  let postsText = '';
  let charCount = 0;
  const MAX_CHARS = 15000;

  for (let i = 0; i < posts.length; i++) {
    const entry = `${i + 1}. "${posts[i].text}" (published: ${posts[i].publishedAt.toISOString().split('T')[0]}${
      posts[i].engagementMetrics?.likes ? `, likes: ${posts[i].engagementMetrics!.likes}` : ''
    })`;

    if (charCount + entry.length > MAX_CHARS) break;
    postsText += entry + '\n';
    charCount += entry.length;
  }

  const prompt = `You are a writing style analyst. Analyze these ${posts.length} social media posts from a ${platform} account and extract the author's voice profile.

POSTS:
${postsText}

Return ONLY valid JSON with this structure:
{
  "toneDescriptors": ["3-5 descriptors like conversational, witty, direct, professional, etc."],
  "writingStyle": "2-3 sentence description of overall writing style",
  "vocabularyLevel": "casual | professional | technical | mixed",
  "sentenceStructure": "Description of typical sentence patterns",
  "emojiUsage": "never | rare | moderate | frequent",
  "hashtagStyle": "Description of hashtag usage patterns",
  "ctaPatterns": "How they typically end posts or drive action",
  "contentThemes": ["3-5 recurring topics or themes"],
  "examplePhrases": ["3-5 representative phrases that capture their voice"],
  "uniqueMannerisms": "Distinctive writing habits, catchphrases, or patterns"
}`;

  const vertexAI = getVertexAI();
  const model = vertexAI.getGenerativeModel({
    model: TEXT_MODEL,
    safetySettings: [
      { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
      { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
      { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
      { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
    ],
  });

  // Retry with exponential backoff for 429 rate limits
  let result;
  const maxRetries = 3;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      result = await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.5,
          topP: 0.95,
          maxOutputTokens: 4096,
        },
        thinkingConfig: { thinkingLevel: 'MINIMAL' },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any);
      break;
    } catch (aiError: unknown) {
      const isRateLimit = aiError instanceof Error && (
        aiError.message?.includes('429') ||
        aiError.message?.includes('RESOURCE_EXHAUSTED') ||
        (aiError as { code?: number }).code === 429
      );
      if (isRateLimit && attempt < maxRetries) {
        const delay = Math.pow(2, attempt) * 5000;
        console.warn(`[Voice Profile] Rate limited on attempt ${attempt}/${maxRetries}, retrying in ${delay / 1000}s...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      } else {
        throw aiError;
      }
    }
  }

  const responseText = result?.response?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!responseText) return null;

  // Parse JSON from response
  let jsonText = responseText.trim();
  const codeBlockMatch = jsonText.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (codeBlockMatch) jsonText = codeBlockMatch[1].trim();

  const firstBrace = jsonText.indexOf('{');
  const lastBrace = jsonText.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    jsonText = jsonText.substring(firstBrace, lastBrace + 1);
  }

  return JSON.parse(jsonText);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const { workspaceId } = await params;

  try {
    if (!verifyCloudTasksRequest()) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Tasks' },
        { status: 401 }
      );
    }

    const payload: VoiceProfileTaskPayload = await request.json();
    const { socialAccountId, platform, maxPosts } = payload;

    if (!socialAccountId || !platform || !workspaceId) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    // Generation timestamp — used to detect if a newer task has taken over
    const generationStartedAt = Timestamp.now();

    console.log(`[Voice Profile] Starting for account ${socialAccountId} (${platform})`);

    // Load the social account
    const accountDoc = await adminDb.collection('social_accounts').doc(socialAccountId).get();
    if (!accountDoc.exists) {
      return NextResponse.json({ error: 'Social account not found' }, { status: 400 });
    }

    const account = { id: accountDoc.id, ...accountDoc.data() } as SocialAccount;
    if (!account.isActive) {
      return NextResponse.json({ error: 'Social account is inactive' }, { status: 400 });
    }
    if (!account.accessToken) {
      return NextResponse.json({ error: 'No access token' }, { status: 400 });
    }

    // Create or update voice profile doc
    const profileQuery = await adminDb.collection('voice_profiles')
      .where('socialAccountId', '==', socialAccountId)
      .limit(1)
      .get();

    let profileRef: DocumentReference;
    if (profileQuery.empty) {
      profileRef = adminDb.collection('voice_profiles').doc();
    } else {
      profileRef = profileQuery.docs[0].ref;
    }

    await profileRef.set({
      workspaceId,
      socialAccountId,
      platform,
      accountName: account.accountName,
      accountHandle: account.accountHandle,
      status: 'fetching',
      generationStartedAt,
    }, { merge: true });

    // Update social account status
    await adminDb.collection('social_accounts').doc(socialAccountId).update({
      voiceProfileStatus: 'fetching',
    });

    // Helper: check if this task is still the current one (no newer task has taken over)
    const isStaleTask = async (): Promise<boolean> => {
      const currentProfile = await profileRef.get();
      if (!currentProfile.exists) return true; // profile was deleted (disconnect)
      const data = currentProfile.data();
      const currentStart = data?.generationStartedAt?.toMillis?.() || 0;
      const ourStart = generationStartedAt.toMillis();
      return currentStart > ourStart; // a newer task has claimed this profile
    };

    // Helper: safely update a doc, ignoring NOT_FOUND errors (account/profile deleted mid-task)
    const safeUpdate = async (
      ref: DocumentReference,
      data: Record<string, unknown>
    ): Promise<boolean> => {
      try {
        await ref.update(data);
        return true;
      } catch (err: unknown) {
        if ((err as { code?: number }).code === 5) {
          console.log(`[Voice Profile] Doc ${ref.path} was deleted, skipping update`);
          return false;
        }
        throw err;
      }
    };

    // Fetch posts
    const fetcher = await getFetcher(platform);
    if (!fetcher) {
      await safeUpdate(profileRef, { status: 'failed', error: `No fetcher for platform: ${platform}` });
      await safeUpdate(adminDb.collection('social_accounts').doc(socialAccountId), { voiceProfileStatus: 'failed' });
      return NextResponse.json({ error: `Unsupported platform: ${platform}` }, { status: 400 });
    }

    let posts: PlatformPost[];
    try {
      posts = await fetcher.fetchHistoricalPosts(account, { maxPosts: maxPosts || 50 });
    } catch (fetchError) {
      console.error(`[Voice Profile] Fetch error for ${platform}:`, fetchError);
      await safeUpdate(profileRef, {
        status: 'failed',
        error: fetchError instanceof Error ? fetchError.message : 'Failed to fetch posts',
      });
      await safeUpdate(adminDb.collection('social_accounts').doc(socialAccountId), { voiceProfileStatus: 'failed' });
      // Return 500 for transient errors so Cloud Tasks retries
      return NextResponse.json({ error: 'Failed to fetch posts' }, { status: 500 });
    }

    // After fetching, check if we've been superseded by a newer task or a disconnect
    if (await isStaleTask()) {
      console.log(`[Voice Profile] Stale task detected after fetch for ${socialAccountId}, aborting`);
      return NextResponse.json({ success: false, reason: 'superseded' }, { status: 200 });
    }

    if (posts.length === 0) {
      await safeUpdate(profileRef, {
        status: 'completed',
        postCount: 0,
        analysis: null,
        analyzedAt: Timestamp.now(),
        error: 'No posts found to analyze',
      });
      await safeUpdate(adminDb.collection('social_accounts').doc(socialAccountId), {
        voiceProfileStatus: 'completed',
        voiceProfileId: profileRef.id,
        lastVoiceSyncAt: Timestamp.now(),
      });
      return NextResponse.json({ success: true, postCount: 0 });
    }

    // Update status to analyzing (skip temporary platform_posts storage — we pass posts
    // directly to Vertex AI so there's nothing to orphan if the task is interrupted)
    await safeUpdate(profileRef, { status: 'analyzing' });
    await safeUpdate(adminDb.collection('social_accounts').doc(socialAccountId), {
      voiceProfileStatus: 'analyzing',
    });

    // Analyze with Vertex AI
    let analysis;
    try {
      analysis = await analyzePostsWithVertexAI(posts, platform);
    } catch (analysisError) {
      console.error(`[Voice Profile] Analysis error:`, analysisError);
      await safeUpdate(profileRef, {
        status: 'failed',
        error: analysisError instanceof Error ? analysisError.message : 'Analysis failed',
      });
      await safeUpdate(adminDb.collection('social_accounts').doc(socialAccountId), { voiceProfileStatus: 'failed' });
      return NextResponse.json({ error: 'Analysis failed' }, { status: 500 });
    }

    // Before saving results, check one more time that we haven't been superseded
    if (await isStaleTask()) {
      console.log(`[Voice Profile] Stale task detected after analysis for ${socialAccountId}, aborting`);
      return NextResponse.json({ success: false, reason: 'superseded' }, { status: 200 });
    }

    // Save completed profile
    await safeUpdate(profileRef, {
      status: 'completed',
      analysis: analysis || null,
      postCount: posts.length,
      analyzedAt: Timestamp.now(),
      error: null,
    });

    // Update social account
    await safeUpdate(adminDb.collection('social_accounts').doc(socialAccountId), {
      voiceProfileStatus: 'completed',
      voiceProfileId: profileRef.id,
      lastVoiceSyncAt: Timestamp.now(),
    });

    console.log(`[Voice Profile] Completed for ${platform} @${account.accountHandle}: ${posts.length} posts analyzed`);

    return NextResponse.json({
      success: true,
      postCount: posts.length,
      profileId: profileRef.id,
    });

  } catch (error) {
    console.error('[Voice Profile] Unexpected error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Voice profile generation failed' },
      { status: 500 }
    );
  }
}
