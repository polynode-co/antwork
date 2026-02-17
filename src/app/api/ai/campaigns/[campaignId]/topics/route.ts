import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { Campaign, BrandDNA, CampaignTopic, resolveBilingualString, resolveBilingualArray } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { buildBrandContext } from '@/lib/ai/shared-helpers';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { checkAICredits } from '@/lib/quota-helpers';
import { runTopicPipeline } from '@/lib/ai/agents/campaign-plan/topic-pipeline';
import type { TopicPipelineInput } from '@/lib/ai/agents/campaign-plan/types';


const adminDb = getAdminDb();

/**
 * GET /api/ai/campaigns/[campaignId]/topics
 * Returns current topics from campaign_plans/{campaignId}
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const campaignId = params.campaignId;

    const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
    if (!planDoc.exists) {
      return NextResponse.json({ error: 'Topics not found' }, { status: 404 });
    }

    const data = planDoc.data();
    if (!data?.topics) {
      return NextResponse.json({ error: 'No topics in campaign plan' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      topics: data.topics,
      createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : data.createdAt,
      updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : data.updatedAt,
    });
  } catch (error) {
    console.error('Error fetching topics:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch topics' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/ai/campaigns/[campaignId]/topics
 * Saves updated topics (with accept/reject status, edits)
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) return authResult;

    const campaignId = params.campaignId;
    const body = await request.json();
    const { topics } = body;

    if (!topics || !Array.isArray(topics)) {
      return NextResponse.json({ error: 'Topics array is required' }, { status: 400 });
    }

    // Check plan hasn't been approved
    const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
    if (planDoc.exists && planDoc.data()?.planApprovedAt) {
      return NextResponse.json(
        { error: 'Topics have already been approved and cannot be modified' },
        { status: 403 }
      );
    }

    await adminDb.collection('campaign_plans').doc(campaignId).set({
      topics,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    // Sync status changes to workspace_topics
    try {
      const statusMap: Record<string, string> = {
        accepted: 'ready',
        rejected: 'archived',
        pending: 'idea',
      };

      for (const topic of topics) {
        const mappedStatus = statusMap[topic.status];
        if (!mappedStatus) continue;

        // Find matching workspace topic by campaignTopicId
        const wsTopicQuery = await adminDb
          .collection('workspace_topics')
          .where('campaignId', '==', campaignId)
          .where('campaignTopicId', '==', topic.id)
          .limit(1)
          .get();

        if (!wsTopicQuery.empty) {
          await wsTopicQuery.docs[0].ref.update({
            status: mappedStatus,
            title: topic.title,
            description: topic.description || '',
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
      }
    } catch (syncError) {
      console.error('Error syncing topic status to workspace_topics:', syncError);
    }

    return NextResponse.json({ success: true, topics });
  } catch (error) {
    console.error('Error updating topics:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update topics' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/ai/campaigns/[campaignId]/topics
 * With action: 'suggest-more' - triggers additional topic generation
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) return authResult;
    const authenticatedUserId = authResult.userId;

    const campaignId = params.campaignId;
    const body = await request.json();
    const { action, userId, workspaceId, locale } = body;

    if (action !== 'suggest-more') {
      return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
    }

    if (!userId || !workspaceId) {
      return NextResponse.json({ error: 'Missing userId or workspaceId' }, { status: 400 });
    }

    if (authenticatedUserId !== userId) {
      return NextResponse.json({ error: 'Unauthorized - User ID mismatch' }, { status: 403 });
    }

    // Check credits
    try {
      await checkAICredits(userId, 5);
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'Insufficient AI credits' },
        { status: 403 }
      );
    }

    // Fetch campaign
    const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
    if (!campaignDoc.exists) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }
    const campaign = { id: campaignDoc.id, ...campaignDoc.data() } as Campaign & { id: string };

    // Fetch existing topics
    const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
    const existingTopics: CampaignTopic[] = planDoc.exists ? (planDoc.data()?.topics || []) : [];

    // Fetch brand DNA
    const brandDnaQuery = await adminDb
      .collection('brand_dna')
      .where('workspaceId', '==', workspaceId)
      .limit(1)
      .get();

    if (brandDnaQuery.empty) {
      return NextResponse.json({ error: 'Brand DNA not found' }, { status: 404 });
    }

    const brandDna = brandDnaQuery.docs[0].data() as BrandDNA;
    const brandContext = buildBrandContext(brandDna);

    const brief = campaign.settings?.brief || '';
    const platforms = campaign.settings?.platforms || [];
    const language = locale || campaign.settings?.language || 'en';

    const parseFirestoreDate = (date: unknown): Date => {
      if (!date) return new Date();
      if (date instanceof Date) return date;
      if (typeof date === 'object' && date !== null && 'toDate' in date && typeof (date as { toDate: () => Date }).toDate === 'function') {
        return (date as { toDate: () => Date }).toDate();
      }
      if (typeof date === 'object' && date !== null && '_seconds' in date) {
        const ts = date as { _seconds: number; _nanoseconds?: number };
        return new Date(ts._seconds * 1000 + (ts._nanoseconds || 0) / 1000000);
      }
      if (typeof date === 'object' && date !== null && 'seconds' in date) {
        const ts = date as { seconds: number; nanoseconds?: number };
        return new Date(ts.seconds * 1000 + (ts.nanoseconds || 0) / 1000000);
      }
      if (typeof date === 'string') {
        const parsed = new Date(date);
        if (!isNaN(parsed.getTime())) return parsed;
      }
      return new Date();
    };

    const startDate = parseFirestoreDate(campaign.startDate);
    const endDate = parseFirestoreDate(campaign.endDate);

    // Fetch workspace datastore ID if available
    let dataStoreId: string | undefined;
    try {
      const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
      if (workspaceDoc.exists) {
        const searchConfig = workspaceDoc.data()?.searchConfig;
        if (searchConfig?.status === 'active' && searchConfig?.dataStoreId) {
          dataStoreId = searchConfig.dataStoreId;
        }
      }
    } catch (error) {
      console.warn('[Topics API] Failed to fetch workspace datastore:', error);
    }

    // Build rich brand description
    const brandDescParts: string[] = [];
    brandDescParts.push(`Brand Name: ${brandDna.brandIdentity?.brandName || 'Unknown'}`);
    if (brandDna.brandIdentity?.website) brandDescParts.push(`Website: ${brandDna.brandIdentity.website}`);
    if (brandDna.contentGuidelines?.keyMessages) brandDescParts.push(`Key Messages: ${brandDna.contentGuidelines.keyMessages}`);
    const tone = resolveBilingualArray(brandDna.contentGuidelines?.toneOfVoice, language);
    if (tone.length > 0) brandDescParts.push(`Tone of Voice: ${tone.join(', ')}`);
    const audience = resolveBilingualArray(brandDna.contentGuidelines?.targetAudience, language);
    if (audience.length > 0) brandDescParts.push(`Target Audience: ${audience.join(', ')}`);
    const goals = resolveBilingualArray(brandDna.contentGuidelines?.mainGoals, language);
    if (goals.length > 0) brandDescParts.push(`Brand Goals: ${goals.join(', ')}`);
    const guidance = resolveBilingualString(brandDna.contentGuidelines?.additionalGuidance, language);
    if (guidance) brandDescParts.push(`Additional Guidance: ${guidance}`);

    // Generate 5 additional topics
    const pipelineInput: TopicPipelineInput = {
      brandContext,
      brandDescription: brandDescParts.join('\n'),
      brief,
      platforms,
      numberOfPosts: 4, // Will generate ceil(4*1.5) = 6 new topics
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      language,
      existingTopics: existingTopics.map(t => t.title),
      dataStoreId,
    };

    const result = await runTopicPipeline(pipelineInput);

    // Add new topics with 'pending' status and unique IDs
    const maxExistingIdx = existingTopics.reduce((max, t) => {
      const match = t.id.match(/topic-(\d+)/);
      return match ? Math.max(max, parseInt(match[1], 10)) : max;
    }, 0);

    const newTopics: CampaignTopic[] = result.topics.map((topic, idx) => ({
      ...topic,
      id: `topic-${maxExistingIdx + idx + 1}`,
      status: 'pending' as const,
    }));

    const allTopics = [...newTopics, ...existingTopics];

    await adminDb.collection('campaign_plans').doc(campaignId).set({
      topics: allTopics,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    // Dual-write new topics to workspace_topics
    try {
      const batch = adminDb.batch();
      for (const topic of newTopics) {
        const ref = adminDb.collection('workspace_topics').doc();
        batch.set(ref, {
          workspaceId,
          campaignId,
          title: topic.title,
          description: topic.description || '',
          contentType: topic.contentType || '',
          suggestedPlatforms: topic.suggestedPlatforms || [],
          suggestedGoal: topic.suggestedGoal || '',
          suggestedVoice: topic.suggestedVoice || '',
          tags: topic.tags || [],
          dataSource: topic.dataSource || '',
          status: 'idea',
          source: 'campaign',
          postIds: [],
          createdBy: userId,
          campaignTopicId: topic.id,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (dualWriteError) {
      console.error('Error dual-writing suggest-more topics:', dualWriteError);
    }

    // Record credits
    const { promptTokens, outputTokens } = result.totalTokens;
    const creditsUsed = calculateCreditsFromTokens(promptTokens, outputTokens);
    if (creditsUsed > 0) {
      try {
        await recordAICreditUsage(userId, creditsUsed, {
          workspaceId,
          operation: 'campaign-topics-more',
          campaignId,
          tokenUsage: { promptTokens, outputTokens, totalTokens: promptTokens + outputTokens },
        });
      } catch (error) {
        console.error('Error recording AI credit usage:', error);
      }
    }

    return NextResponse.json({
      success: true,
      topics: allTopics,
      newTopicCount: newTopics.length,
    });
  } catch (error) {
    console.error('Error generating more topics:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to generate more topics' },
      { status: 500 }
    );
  }
}
