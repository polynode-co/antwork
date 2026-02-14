import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { Campaign, BrandDNA } from '@/types/database';
import { buildBrandContext } from '@/lib/ai/shared-helpers';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import type { CampaignPlanTaskPayload } from '@/services/cloud-tasks-service';
import { runTopicPipeline } from '@/lib/ai/agents/campaign-plan/topic-pipeline';
import type { TopicPipelineInput } from '@/lib/ai/agents/campaign-plan/types';
import { calculatePostCount } from '@/lib/campaign-utils';

const adminDb = getAdminDb();

/**
 * Verify request is from Cloud Tasks
 */
function verifyCloudTasksRequest(): boolean {
  const headersList = headers();
  const taskName = headersList.get('X-CloudTasks-TaskName');
  const queueName = headersList.get('X-CloudTasks-QueueName');
  return !!(taskName && queueName);
}

/**
 * POST /api/tasks/campaigns/[campaignId]/topics
 *
 * Cloud Tasks handler for V2 topic generation.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  const campaignId = params.campaignId;

  try {
    if (!verifyCloudTasksRequest()) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Tasks' },
        { status: 401 }
      );
    }

    const payload: CampaignPlanTaskPayload = await request.json();
    const { userId, workspaceId, userLocale } = payload;
    const planLanguage = userLocale || 'en';

    if (!userId || !workspaceId || !campaignId) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    // Fetch campaign
    const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
    if (!campaignDoc.exists) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 400 });
    }

    const campaignData = campaignDoc.data();
    const campaign = { id: campaignDoc.id, ...campaignData } as Campaign & { id: string };

    // Fetch brand DNA
    const brandDnaQuery = await adminDb
      .collection('brand_dna')
      .where('workspaceId', '==', workspaceId)
      .limit(1)
      .get();

    if (brandDnaQuery.empty) {
      await adminDb.collection('campaigns').doc(campaignId).update({
        planGenerationStatus: 'failed',
        planGenerationError: 'Brand DNA not found',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return NextResponse.json({ error: 'Brand DNA not found' }, { status: 400 });
    }

    const brandDna = brandDnaQuery.docs[0].data() as BrandDNA;

    // Validate V2 brief exists
    const brief = campaign.settings?.brief;
    if (!brief || !brief.trim()) {
      await adminDb.collection('campaigns').doc(campaignId).update({
        planGenerationStatus: 'failed',
        planGenerationError: 'Campaign brief is required for V2 pipeline',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return NextResponse.json({ error: 'Campaign brief is required' }, { status: 400 });
    }

    // Update status to 'generating'
    await adminDb.collection('campaigns').doc(campaignId).update({
      planGenerationStatus: 'generating',
      planGenerationError: null,
      planGenerationStartedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Build brand context
    const baseBrandContext = buildBrandContext(brandDna);

    // Fetch knowledge base data
    let knowledgeBaseData: {
      products?: Array<{ name: string; description: string; keyFeatures?: string[]; pricing?: string }>;
      metrics?: Array<{ description: string }>;
    } | null = null;

    try {
      const brandIdentity = brandDna.brandIdentity as { products?: Array<{ name: string; description: string; keyFeatures?: string[]; pricing?: string }> } | undefined;
      if (brandIdentity?.products && Array.isArray(brandIdentity.products) && brandIdentity.products.length > 0) {
        knowledgeBaseData = { products: brandIdentity.products };
      } else {
        const knowledgeBaseDoc = await adminDb.collection('knowledge_base').doc(workspaceId).get();
        if (knowledgeBaseDoc.exists) {
          const kbData = knowledgeBaseDoc.data();
          if (kbData?.products || kbData?.metrics) {
            knowledgeBaseData = {
              products: kbData.products || [],
              metrics: kbData.metrics || [],
            };
          }
        }
      }
    } catch (error) {
      console.warn('[Topic Generation Task] Failed to fetch knowledge base data:', error);
    }

    const brandContext = {
      ...baseBrandContext,
      knowledgeBase: knowledgeBaseData,
    };

    // Parse dates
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
    const platforms = campaign.settings?.platforms || [];
    const postingFrequency = campaign.settings?.postingFrequency || campaign.postFrequency || 'weekly';
    const numberOfPosts = calculatePostCount(
      startDate.toISOString().split('T')[0],
      endDate.toISOString().split('T')[0],
      postingFrequency
    );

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
      console.warn('[Topic Generation Task] Failed to fetch workspace datastore:', error);
    }

    // Run V2 topic pipeline
    const pipelineInput: TopicPipelineInput = {
      brandContext,
      brief,
      platforms,
      numberOfPosts,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      language: planLanguage,
      dataStoreId,
    };

    const result = await runTopicPipeline(pipelineInput);

    // Save topics with 'pending' status
    const topicsWithStatus = result.topics.map(topic => ({
      ...topic,
      status: 'pending' as const,
    }));

    await adminDb.collection('campaign_plans').doc(campaignId).set({
      campaignId,
      workspaceId,
      userId,
      topics: topicsWithStatus,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    // Update campaign status to completed
    await adminDb.collection('campaigns').doc(campaignId).update({
      planGenerationStatus: 'completed',
      planGenerationError: null,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Record credits
    const { promptTokens, outputTokens } = result.totalTokens;
    const creditsUsed = calculateCreditsFromTokens(promptTokens, outputTokens);

    if (creditsUsed > 0) {
      try {
        let workspaceName: string | undefined;
        try {
          const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
          if (workspaceDoc.exists) {
            workspaceName = workspaceDoc.data()?.name;
          }
        } catch (error) {
          console.error('Error fetching workspace name:', error);
        }

        await recordAICreditUsage(userId, creditsUsed, {
          workspaceId,
          workspaceName,
          operation: 'campaign-topics',
          campaignId,
          tokenUsage: {
            promptTokens,
            outputTokens,
            totalTokens: promptTokens + outputTokens,
          },
        });
      } catch (error) {
        console.error('Error recording AI credit usage:', error);
      }
    }

    console.log(`[Topic Generation Task] Success. Topics: ${result.topics.length}, Tokens: ${promptTokens}+${outputTokens}`);

    return NextResponse.json({
      success: true,
      topicCount: result.topics.length,
    });

  } catch (error) {
    console.error('[Topic Generation Task] Error:', error);

    try {
      await adminDb.collection('campaigns').doc(campaignId).update({
        planGenerationStatus: 'failed',
        planGenerationError: error instanceof Error ? error.message : 'Failed to generate topics',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (updateError) {
      console.error('[Topic Generation Task] Error updating status to failed:', updateError);
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to generate topics' },
      { status: 500 }
    );
  }
}
