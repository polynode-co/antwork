import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { Campaign, CampaignTopic } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { CloudTasksService } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

// Platform-specific optimal posting times (simplified for scheduling)
const PLATFORM_OPTIMAL_HOURS: Record<string, number[]> = {
  linkedin: [8, 10, 12, 17],
  x: [9, 12, 17, 18],
  instagram: [11, 13, 17, 19],
  facebook: [9, 13, 16, 19],
  tiktok: [12, 19, 20, 21],
  threads: [8, 12, 17, 19],
  youtube: [15, 17, 18, 20],
  pinterest: [14, 20, 21],
};

const DEFAULT_HOURS = [9, 12, 15, 18];

function getOptimalHour(platforms: string[], index: number): number {
  // Get hours from the first platform or default
  const hours = platforms.length > 0
    ? (PLATFORM_OPTIMAL_HOURS[platforms[0].toLowerCase()] || DEFAULT_HOURS)
    : DEFAULT_HOURS;
  return hours[index % hours.length];
}

/**
 * POST /api/ai/campaigns/[campaignId]/topics/approve
 *
 * Approve curated topics -> converts accepted topics to PlannedPost format
 * and triggers post generation.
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
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const { userId, workspaceId } = body;

    if (!userId || !workspaceId) {
      return NextResponse.json({ error: 'Missing userId or workspaceId' }, { status: 400 });
    }

    if (authenticatedUserId !== userId) {
      return NextResponse.json({ error: 'Unauthorized - User ID mismatch' }, { status: 403 });
    }

    // Fetch campaign plan with topics
    const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
    if (!planDoc.exists) {
      return NextResponse.json({ error: 'Campaign plan not found' }, { status: 404 });
    }

    const planData = planDoc.data();

    // Check if already approved
    if (planData?.planApprovedAt) {
      return NextResponse.json({
        success: true,
        message: 'Topics already approved',
        planApprovedAt: planData.planApprovedAt.toDate ? planData.planApprovedAt.toDate().toISOString() : planData.planApprovedAt,
      });
    }

    const topics: CampaignTopic[] = planData?.topics || [];
    const acceptedTopics = topics.filter(t => t.status === 'accepted');

    if (acceptedTopics.length < 3) {
      return NextResponse.json(
        { error: 'Select at least 3 topics to proceed' },
        { status: 400 }
      );
    }

    // Fetch campaign for date range
    const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
    if (!campaignDoc.exists) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const campaignData = campaignDoc.data();
    const campaign = { id: campaignDoc.id, ...campaignData } as Campaign & { id: string };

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
    const campaignPlatforms = campaign.settings?.platforms || [];

    // Auto-distribute accepted topics across the date range
    const totalAccepted = acceptedTopics.length;
    const rangeMs = endDate.getTime() - startDate.getTime();
    const interval = totalAccepted > 1 ? rangeMs / (totalAccepted - 1) : 0;

    // Helper: ensure value is a flat string array (handles bilingual objects, nested arrays, etc.)
    const toStringArray = (val: unknown, fallback: string): string[] => {
      if (!val) return [fallback];
      if (typeof val === 'string') return [val];
      if (Array.isArray(val)) return val.filter(v => typeof v === 'string') as string[];
      if (typeof val === 'object' && val !== null) {
        // Bilingual object: pick first available locale
        const obj = val as Record<string, unknown>;
        for (const key of ['en', 'es']) {
          if (Array.isArray(obj[key])) return (obj[key] as string[]).filter(v => typeof v === 'string');
          if (typeof obj[key] === 'string') return [obj[key] as string];
        }
      }
      return [fallback];
    };

    // Convert accepted topics to PlannedPost format
    const posts = acceptedTopics.map((topic, idx) => {
      const postDate = new Date(startDate.getTime() + (interval * idx));
      const suggestedPlatforms = Array.isArray(topic.suggestedPlatforms) ? topic.suggestedPlatforms : [];
      const platforms = suggestedPlatforms.length > 0
        ? suggestedPlatforms.filter(p => campaignPlatforms.includes(p))
        : campaignPlatforms;
      const finalPlatforms = platforms.length > 0 ? platforms : campaignPlatforms;

      const hour = getOptimalHour(finalPlatforms, idx);
      postDate.setHours(hour, 0, 0, 0);

      return {
        scheduledFor: postDate.toISOString(),
        suggestedTime: `${String(hour).padStart(2, '0')}:00`,
        platforms: finalPlatforms.map(String),
        targetAudience: toStringArray(campaign.settings?.targetAudience, 'General audience'),
        primaryPurpose: [String(topic.suggestedGoal || 'Engagement')],
        toneOfVoice: [String(topic.suggestedVoice || 'Professional')],
        goal: String(topic.suggestedGoal || ''),
        voice: String(topic.suggestedVoice || ''),
        postFocus: String(topic.description || ''),
        contentType: String(topic.contentType || ''),
        dataSource: String(topic.dataSource || ''),
        topics: Array.isArray(topic.tags) ? topic.tags.map(String) : [],
        topicId: topic.id,
        topicTitle: topic.title,
      };
    });

    const planJson = {
      description: campaign.settings?.brief || campaign.description || 'Campaign generated from curated topics.',
      posts,
      estimatedPosts: posts.length,
    };

    // Save as standard plan format + mark as approved
    // JSON round-trip strips undefined, NaN, Infinity, functions, class instances
    const sanitizedPlan = JSON.parse(JSON.stringify(planJson, (_key, value) => {
      if (typeof value === 'number' && !isFinite(value)) return null;
      if (typeof value === 'function') return undefined;
      return value;
    }));
    await adminDb.collection('campaign_plans').doc(campaignId).set({
      plan: sanitizedPlan,
      planApprovedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    // Update campaign description
    if (campaign.settings?.brief) {
      await adminDb.collection('campaigns').doc(campaignId).update({
        description: campaign.settings.brief.substring(0, 200),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

    // Update workspace_topics: accepted -> 'used', rejected stay 'archived'
    try {
      for (const topic of acceptedTopics) {
        const wsTopicQuery = await adminDb
          .collection('workspace_topics')
          .where('campaignId', '==', campaignId)
          .where('campaignTopicId', '==', topic.id)
          .limit(1)
          .get();

        if (!wsTopicQuery.empty) {
          await wsTopicQuery.docs[0].ref.update({
            status: 'used',
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
      }
    } catch (syncError) {
      console.error('Error syncing approved topics to workspace_topics:', syncError);
    }

    // Trigger post generation via Cloud Tasks (same as V1 flow)
    const postIndices = Array.from({ length: posts.length }, (_, i) => i);
    if (postIndices.length > 0) {
      // Update post generation status
      await adminDb.collection('campaigns').doc(campaignId).update({
        postGenerationStatus: 'pending',
        postGenerationError: null,
        postGenerationProgress: { current: 0, total: postIndices.length },
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      await CloudTasksService.scheduleCampaignPostsBatch(
        campaignId,
        userId,
        workspaceId,
        postIndices
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Topics approved and post generation started',
      postCount: posts.length,
    });
  } catch (error) {
    console.error('Error approving topics:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to approve topics' },
      { status: 500 }
    );
  }
}
