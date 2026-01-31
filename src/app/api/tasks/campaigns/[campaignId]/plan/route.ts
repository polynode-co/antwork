import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { Campaign, BrandDNA } from '@/types/database';
import { getPlatformSpecs } from '@/lib/platforms/common/media-specs';
import {
  getVertexAIModel,
  buildBrandContext,
  fetchWebsiteContent,
  buildToolsForGeneration,
  TEXT_MODEL,
} from '@/lib/ai/shared-helpers';
import { calculateCreditsFromTokens } from '@/lib/ai-credits';
import { recordAICreditUsage } from '@/lib/stripe-usage-tracking';
import { retryWithBackoff } from '@/lib/utils/retry';
import type { CampaignPlanTaskPayload } from '@/services/cloud-tasks-service';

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
 * Validate campaign settings completeness
 */
function validateCampaignSettings(campaign: Campaign & { id?: string }): string | null {
  const missing: string[] = [];

  const toneOfVoice = campaign?.settings?.toneOfVoice &&
    (Array.isArray(campaign.settings.toneOfVoice)
      ? campaign.settings.toneOfVoice.length > 0
      : !!campaign.settings.toneOfVoice);

  if (!toneOfVoice) {
    missing.push('Tone of Voice');
  }

  if (missing.length > 0) {
    return `Campaign settings incomplete. Please complete the following fields in the campaign: ${missing.join(', ')}`;
  }

  return null;
}

/**
 * Format platform media specifications for prompt
 */
function formatPlatformMediaSpecsForPrompt(platforms: string[]): string {
  const parts: string[] = [];

  for (const platform of platforms) {
    const specs = getPlatformSpecs(platform.toLowerCase());
    if (!specs) continue;

    const mediaTypes: string[] = [];

    if (specs.mediaTypes.image) {
      mediaTypes.push('image');
    }
    if (specs.mediaTypes.video) {
      mediaTypes.push('video');
    }
    if (specs.mediaTypes.document) {
      mediaTypes.push('document');
    }
    if (specs.mediaTypes.gif) {
      mediaTypes.push('gif');
    }

    const platformInfo: string[] = [];
    platformInfo.push(`- ${specs.displayName} (${platform}):`);

    if (mediaTypes.length > 0) {
      platformInfo.push(`  * Supported media types: ${mediaTypes.join(', ')}`);
    } else {
      platformInfo.push(`  * Supported media types: none (text-only)`);
    }

    if (specs.maxTotalItems > 1) {
      platformInfo.push(`  * Max media items per post: ${specs.maxTotalItems}`);
    }

    if (specs.canMixImageAndVideo) {
      platformInfo.push(`  * Can mix images and videos: Yes`);
    }

    parts.push(platformInfo.join('\n'));
  }

  return parts.length > 0 ? parts.join('\n') : '';
}

interface PlannedPost {
  scheduledFor: string;
  suggestedTime: string;
  platforms: string[];
  targetAudience: string[];
  primaryPurpose: string[];
  toneOfVoice: string[];
  goal?: string;
  voice?: string;
  postFocus?: string;
  topics?: string[];
}

interface CampaignPlan {
  posts: PlannedPost[];
  description: string;
  estimatedPosts: number;
}

// Platform-specific optimal posting times based on engagement research
// Each platform has different peak engagement windows
const PLATFORM_OPTIMAL_TIMES: Record<string, Array<{ hour: number; minute: number; weight: number }>> = {
  linkedin: [
    // Weekday mornings (professionals checking before work)
    { hour: 7, minute: 30, weight: 3 },
    { hour: 8, minute: 0, weight: 4 },
    { hour: 8, minute: 30, weight: 3 },
    // Mid-morning (work break)
    { hour: 10, minute: 0, weight: 4 },
    { hour: 10, minute: 30, weight: 3 },
    // Lunch time
    { hour: 12, minute: 0, weight: 5 },
    { hour: 12, minute: 30, weight: 4 },
    // Afternoon
    { hour: 14, minute: 0, weight: 3 },
    // End of workday
    { hour: 17, minute: 0, weight: 4 },
    { hour: 17, minute: 30, weight: 3 },
  ],
  x: [
    // Morning commute
    { hour: 8, minute: 0, weight: 3 },
    { hour: 9, minute: 0, weight: 4 },
    // Lunch break
    { hour: 12, minute: 0, weight: 5 },
    { hour: 13, minute: 0, weight: 4 },
    // Afternoon
    { hour: 15, minute: 0, weight: 3 },
    { hour: 16, minute: 0, weight: 4 },
    // Evening peak
    { hour: 17, minute: 0, weight: 4 },
    { hour: 18, minute: 0, weight: 5 },
    { hour: 19, minute: 0, weight: 4 },
    { hour: 20, minute: 0, weight: 3 },
  ],
  instagram: [
    // Morning
    { hour: 7, minute: 0, weight: 3 },
    { hour: 8, minute: 0, weight: 3 },
    // Lunch
    { hour: 11, minute: 0, weight: 4 },
    { hour: 12, minute: 0, weight: 4 },
    { hour: 13, minute: 0, weight: 3 },
    // Afternoon/Evening peak
    { hour: 17, minute: 0, weight: 4 },
    { hour: 18, minute: 0, weight: 5 },
    { hour: 19, minute: 0, weight: 5 },
    { hour: 20, minute: 0, weight: 4 },
    { hour: 21, minute: 0, weight: 3 },
  ],
  facebook: [
    // Morning
    { hour: 9, minute: 0, weight: 4 },
    { hour: 10, minute: 0, weight: 3 },
    // Lunch
    { hour: 12, minute: 0, weight: 4 },
    { hour: 13, minute: 0, weight: 5 },
    // Afternoon
    { hour: 15, minute: 0, weight: 4 },
    { hour: 16, minute: 0, weight: 4 },
    // Evening
    { hour: 18, minute: 0, weight: 4 },
    { hour: 19, minute: 0, weight: 5 },
    { hour: 20, minute: 0, weight: 4 },
  ],
  tiktok: [
    // Morning
    { hour: 7, minute: 0, weight: 3 },
    { hour: 8, minute: 0, weight: 3 },
    // Midday
    { hour: 12, minute: 0, weight: 4 },
    // Evening peak (highest engagement)
    { hour: 19, minute: 0, weight: 5 },
    { hour: 20, minute: 0, weight: 5 },
    { hour: 21, minute: 0, weight: 5 },
    { hour: 22, minute: 0, weight: 4 },
  ],
  youtube: [
    // Afternoon
    { hour: 14, minute: 0, weight: 3 },
    { hour: 15, minute: 0, weight: 4 },
    { hour: 16, minute: 0, weight: 4 },
    // Evening peak
    { hour: 17, minute: 0, weight: 4 },
    { hour: 18, minute: 0, weight: 5 },
    { hour: 19, minute: 0, weight: 5 },
    { hour: 20, minute: 0, weight: 5 },
    { hour: 21, minute: 0, weight: 4 },
  ],
  pinterest: [
    // Evening/Night peak
    { hour: 20, minute: 0, weight: 5 },
    { hour: 21, minute: 0, weight: 5 },
    { hour: 22, minute: 0, weight: 4 },
    { hour: 23, minute: 0, weight: 3 },
    // Lunch
    { hour: 12, minute: 0, weight: 3 },
    { hour: 14, minute: 0, weight: 3 },
  ],
  threads: [
    // Similar to Instagram
    { hour: 8, minute: 0, weight: 3 },
    { hour: 12, minute: 0, weight: 4 },
    { hour: 17, minute: 0, weight: 4 },
    { hour: 18, minute: 0, weight: 5 },
    { hour: 19, minute: 0, weight: 5 },
    { hour: 20, minute: 0, weight: 4 },
  ],
};

// Default/fallback optimal time slots (balanced across the day)
const DEFAULT_OPTIMAL_TIMES = [
  { hour: 9, minute: 0, weight: 4 },
  { hour: 10, minute: 0, weight: 3 },
  { hour: 12, minute: 0, weight: 5 },
  { hour: 13, minute: 0, weight: 4 },
  { hour: 15, minute: 0, weight: 3 },
  { hour: 17, minute: 0, weight: 4 },
  { hour: 18, minute: 0, weight: 5 },
  { hour: 19, minute: 0, weight: 4 },
  { hour: 20, minute: 0, weight: 3 },
];

interface ExistingPost {
  scheduledFor: Date;
  platforms: string[];
}

/**
 * Get optimal time slots for given platforms, merging and weighting by platform importance
 */
function getOptimalTimesForPlatforms(platforms: string[]): Array<{ hour: number; minute: number; weight: number }> {
  if (!platforms || platforms.length === 0) {
    return DEFAULT_OPTIMAL_TIMES;
  }

  // Collect all time slots from all platforms
  const timeMap = new Map<string, { hour: number; minute: number; totalWeight: number; count: number }>();

  for (const platform of platforms) {
    const platformTimes = PLATFORM_OPTIMAL_TIMES[platform.toLowerCase()] || DEFAULT_OPTIMAL_TIMES;
    for (const slot of platformTimes) {
      const key = `${slot.hour}:${slot.minute}`;
      const existing = timeMap.get(key);
      if (existing) {
        existing.totalWeight += slot.weight;
        existing.count += 1;
      } else {
        timeMap.set(key, { hour: slot.hour, minute: slot.minute, totalWeight: slot.weight, count: 1 });
      }
    }
  }

  // Convert to array and calculate average weight
  const slots = Array.from(timeMap.values()).map(slot => ({
    hour: slot.hour,
    minute: slot.minute,
    weight: slot.totalWeight / slot.count, // Average weight across platforms
  }));

  // Sort by weight (descending) then by hour
  slots.sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    return a.hour - b.hour;
  });

  return slots.length > 0 ? slots : DEFAULT_OPTIMAL_TIMES;
}

/**
 * Select an optimal time slot considering:
 * - Platform-specific optimal times
 * - Existing scheduled posts (to avoid conflicts)
 * - Distribution across different time periods
 * - Day of week variations
 */
function selectOptimalTimeSlot(
  date: Date,
  platforms: string[],
  existingPosts: ExistingPost[],
  usedTimeSlotsForDate: Set<string>
): { hour: number; minute: number } {
  const optimalTimes = getOptimalTimesForPlatforms(platforms);
  const dayOfWeek = date.getDay(); // 0 = Sunday, 6 = Saturday
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

  // Adjust times for weekends (people wake up later, more evening activity)
  const adjustedTimes = optimalTimes.map(slot => {
    if (isWeekend && slot.hour < 9) {
      // Shift early morning slots to later on weekends
      return { ...slot, hour: slot.hour + 2, weight: slot.weight * 0.8 };
    }
    if (isWeekend && slot.hour >= 10 && slot.hour <= 14) {
      // Boost midday slots on weekends
      return { ...slot, weight: slot.weight * 1.2 };
    }
    return slot;
  });

  // Sort by weight with some randomization to avoid always picking the same slot
  const shuffledTimes = adjustedTimes
    .map(slot => ({ ...slot, sortKey: slot.weight + (Math.random() * 0.5) }))
    .sort((a, b) => b.sortKey - a.sortKey);

  // Find a non-conflicting slot
  for (const slot of shuffledTimes) {
    const slotKey = `${slot.hour}:${slot.minute}`;

    // Skip if we already used this time slot for this date
    if (usedTimeSlotsForDate.has(slotKey)) {
      continue;
    }

    // Check for conflicts with existing posts
    const testDate = new Date(date);
    testDate.setHours(slot.hour, slot.minute, 0, 0);

    let hasConflict = false;
    for (const existing of existingPosts) {
      const existingDate = existing.scheduledFor instanceof Date
        ? existing.scheduledFor
        : new Date(existing.scheduledFor);

      if (isNaN(existingDate.getTime())) continue;

      const timeDiff = Math.abs(testDate.getTime() - existingDate.getTime());
      const thirtyMinutes = 30 * 60 * 1000;

      if (timeDiff < thirtyMinutes) {
        const platformsOverlap = platforms.some(p =>
          existing.platforms.map(ep => ep.toLowerCase()).includes(p.toLowerCase())
        );
        if (platformsOverlap) {
          hasConflict = true;
          break;
        }
      }
    }

    if (!hasConflict) {
      return { hour: slot.hour, minute: slot.minute };
    }
  }

  // If all optimal slots conflict, try to find any non-conflicting slot
  // by expanding to all hours
  for (let hour = 8; hour <= 21; hour++) {
    for (const minute of [0, 30]) {
      const slotKey = `${hour}:${minute}`;
      if (usedTimeSlotsForDate.has(slotKey)) continue;

      const testDate = new Date(date);
      testDate.setHours(hour, minute, 0, 0);

      let hasConflict = false;
      for (const existing of existingPosts) {
        const existingDate = existing.scheduledFor instanceof Date
          ? existing.scheduledFor
          : new Date(existing.scheduledFor);

        if (isNaN(existingDate.getTime())) continue;

        const timeDiff = Math.abs(testDate.getTime() - existingDate.getTime());
        const thirtyMinutes = 30 * 60 * 1000;

        if (timeDiff < thirtyMinutes) {
          const platformsOverlap = platforms.some(p =>
            existing.platforms.map(ep => ep.toLowerCase()).includes(p.toLowerCase())
          );
          if (platformsOverlap) {
            hasConflict = true;
            break;
          }
        }
      }

      if (!hasConflict) {
        return { hour, minute };
      }
    }
  }

  // Last resort: return first optimal time
  return { hour: optimalTimes[0].hour, minute: optimalTimes[0].minute };
}

/**
 * Calculate posting dates based on frequency (dates only, times assigned later)
 */
function calculatePostingDates(
  startDate: Date,
  endDate: Date,
  postingFrequency: string
): Date[] {
  const dates: Date[] = [];
  const start = new Date(startDate);
  const end = new Date(endDate);

  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    process.stderr.write(`[calculatePostingDates] ERROR: Invalid dates!\n`);
    const fallback = new Date();
    fallback.setHours(12, 0, 0, 0); // Noon as placeholder
    return [fallback];
  }

  const totalDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  const freqLower = postingFrequency.toLowerCase();
  let numberOfPosts = 1;
  let postsPerDay = 1;

  if (
    freqLower.includes('multiple times per day') ||
    freqLower.includes('multiple') ||
    freqLower.includes('varias veces al día')
  ) {
    numberOfPosts = totalDays * 2;
    postsPerDay = 2;
  } else if (
    freqLower.includes('once per day') ||
    freqLower.includes('daily') ||
    freqLower.includes('una vez al día') ||
    freqLower.includes('diario')
  ) {
    numberOfPosts = totalDays;
    postsPerDay = 1;
  } else if (
    freqLower.includes('3-5 times per week') ||
    freqLower.includes('3-5')
  ) {
    numberOfPosts = Math.ceil((totalDays / 7) * 4);
  } else if (
    freqLower.includes('2-3 times per week') ||
    freqLower.includes('2-3')
  ) {
    numberOfPosts = Math.ceil((totalDays / 7) * 2.5);
  } else if (
    freqLower.includes('once per week') ||
    freqLower.includes('weekly') ||
    freqLower.includes('una vez por semana')
  ) {
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 7));
  } else if (
    freqLower.includes('few times per month') ||
    freqLower.includes('monthly')
  ) {
    numberOfPosts = Math.ceil((totalDays / 30) * 3);
  } else if (
    freqLower.includes('bi-weekly') ||
    freqLower.includes('quincenal')
  ) {
    numberOfPosts = Math.max(1, Math.ceil(totalDays / 14));
  } else {
    numberOfPosts = totalDays;
  }

  numberOfPosts = Math.max(1, numberOfPosts);

  if (numberOfPosts === 1) {
    const midDate = new Date(start.getTime() + (end.getTime() - start.getTime()) / 2);
    midDate.setHours(12, 0, 0, 0); // Placeholder time
    dates.push(midDate);
  } else {
    const startDateOnly = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const endDateOnly = new Date(end.getFullYear(), end.getMonth(), end.getDate());

    if (postsPerDay > 1) {
      // For multiple posts per day, iterate through each day
      const currentDate = new Date(startDateOnly);
      while (currentDate <= endDateOnly && dates.length < numberOfPosts) {
        for (let p = 0; p < postsPerDay && dates.length < numberOfPosts; p++) {
          const postDate = new Date(currentDate);
          postDate.setHours(12, 0, 0, 0); // Placeholder time
          dates.push(postDate);
        }
        currentDate.setDate(currentDate.getDate() + 1);
      }
    } else {
      // Distribute posts evenly across the period
      const interval = (end.getTime() - start.getTime()) / (numberOfPosts - 1);

      for (let i = 0; i < numberOfPosts; i++) {
        const postDate = new Date(start.getTime() + (interval * i));
        postDate.setHours(12, 0, 0, 0); // Placeholder time

        const postDateOnly = new Date(postDate.getFullYear(), postDate.getMonth(), postDate.getDate());
        if (postDateOnly >= startDateOnly && postDateOnly <= endDateOnly) {
          dates.push(postDate);
        }
      }
    }
  }

  dates.sort((a, b) => a.getTime() - b.getTime());

  if (dates.length === 0) {
    const fallbackDate = new Date(start);
    fallbackDate.setHours(12, 0, 0, 0);
    dates.push(fallbackDate);
  }

  return dates;
}

/**
 * Get a varied posting time based on platforms and index
 * Used as fallback when full optimization isn't available
 */
function getVariedPostingTime(index: number, platforms?: string[]): string {
  const optimalTimes = platforms && platforms.length > 0
    ? getOptimalTimesForPlatforms(platforms)
    : DEFAULT_OPTIMAL_TIMES;

  // Use weighted random selection instead of sequential
  const totalWeight = optimalTimes.reduce((sum, slot) => sum + slot.weight, 0);
  let randomValue = (index * 7919) % totalWeight; // Deterministic pseudo-random based on index

  for (const slot of optimalTimes) {
    randomValue -= slot.weight;
    if (randomValue <= 0) {
      const hour = String(slot.hour).padStart(2, '0');
      const minute = String(slot.minute).padStart(2, '0');
      return `${hour}:${minute}`;
    }
  }

  // Fallback
  const fallbackSlot = optimalTimes[index % optimalTimes.length];
  const hour = String(fallbackSlot.hour).padStart(2, '0');
  const minute = String(fallbackSlot.minute).padStart(2, '0');
  return `${hour}:${minute}`;
}

/**
 * Assign optimal times to posting dates considering platform, conflicts, and distribution
 */
function assignOptimalTimesToDates(
  postingDates: Date[],
  platforms: string[],
  existingPosts: ExistingPost[]
): Date[] {
  const datesWithTimes: Date[] = [];

  // Track used time slots per date to ensure variety
  const usedTimeSlotsPerDate = new Map<string, Set<string>>();

  for (let i = 0; i < postingDates.length; i++) {
    const date = new Date(postingDates[i]);
    const dateKey = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

    // Get or create the set of used slots for this date
    if (!usedTimeSlotsPerDate.has(dateKey)) {
      usedTimeSlotsPerDate.set(dateKey, new Set());
    }
    const usedSlots = usedTimeSlotsPerDate.get(dateKey)!;

    // Select optimal time for this post
    const timeSlot = selectOptimalTimeSlot(
      date,
      platforms,
      existingPosts,
      usedSlots
    );

    // Mark this time slot as used for this date
    usedSlots.add(`${timeSlot.hour}:${timeSlot.minute}`);

    // Apply the time to the date
    date.setHours(timeSlot.hour, timeSlot.minute, 0, 0);
    datesWithTimes.push(date);
  }

  return datesWithTimes;
}

/**
 * POST /api/tasks/campaigns/[campaignId]/plan
 *
 * Cloud Tasks handler for campaign plan generation.
 * This endpoint is called by Cloud Tasks, not directly by clients.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  const campaignId = params.campaignId;

  try {
    // Verify request is from Cloud Tasks
    if (!verifyCloudTasksRequest()) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Tasks' },
        { status: 401 }
      );
    }

    const payload: CampaignPlanTaskPayload = await request.json();
    const { userId, workspaceId, platforms: requestedPlatforms, userLocale } = payload;

    // User's application language for plan content (falls back to 'en')
    const planLanguage = userLocale || 'en';

    // Validate required fields
    if (!userId || !workspaceId || !campaignId) {
      // Return 400 for validation errors - no retry
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    // Fetch the campaign
    const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
    if (!campaignDoc.exists) {
      // Return 400 for not found - no retry (permanent error)
      return NextResponse.json(
        { error: 'Campaign not found' },
        { status: 400 }
      );
    }

    const campaignData = campaignDoc.data();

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
      if (typeof date === 'number') {
        return new Date(date);
      }
      return new Date();
    };

    const campaign = {
      id: campaignDoc.id,
      ...campaignData,
      startDate: campaignData?.startDate,
      endDate: campaignData?.endDate,
    } as Campaign & { id: string };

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
      // Return 400 - permanent error, no retry
      return NextResponse.json(
        { error: 'Brand DNA not found' },
        { status: 400 }
      );
    }

    const brandDna = brandDnaQuery.docs[0].data() as BrandDNA;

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
      console.warn('[Campaign Plan Task] Failed to fetch knowledge base data:', error);
    }

    // Validate campaign settings
    const campaignValidationError = validateCampaignSettings(campaign);
    if (campaignValidationError) {
      await adminDb.collection('campaigns').doc(campaignId).update({
        planGenerationStatus: 'failed',
        planGenerationError: campaignValidationError,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      // Return 400 - permanent error, no retry
      return NextResponse.json(
        { error: campaignValidationError },
        { status: 400 }
      );
    }

    // Update campaign status to 'generating'
    await adminDb.collection('campaigns').doc(campaignId).update({
      planGenerationStatus: 'generating',
      planGenerationError: null,
      planGenerationStartedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Check for Vertex AI Search grounding
    let useGrounding = false;
    let searchConfig = null;
    try {
      const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
      if (workspaceDoc.exists) {
        const workspaceData = workspaceDoc.data();
        searchConfig = workspaceData?.searchConfig;
        useGrounding = searchConfig?.status === 'active';
      }
    } catch (error) {
      console.warn('[Campaign Plan Task] Failed to check search config:', error);
    }

    // Calculate posting dates (without times initially)
    const postingFrequency = campaign.settings?.postingFrequency || campaign.postFrequency || 'weekly';
    const startDate = parseFirestoreDate(campaign.startDate);
    const endDate = parseFirestoreDate(campaign.endDate);
    const rawPostingDates = calculatePostingDates(startDate, endDate, postingFrequency);

    // Get existing scheduled posts to avoid conflicts
    const existingPostsQuery = await adminDb
      .collection('posts')
      .where('workspaceId', '==', workspaceId)
      .where('status', 'in', ['draft', 'scheduled'])
      .get();

    const existingPosts: ExistingPost[] = existingPostsQuery.docs.map(doc => {
      const data = doc.data();
      return {
        scheduledFor: data.scheduledFor?.toDate ? data.scheduledFor.toDate() : new Date(data.scheduledFor),
        platforms: data.platforms || [],
      };
    });

    // Determine platforms
    const requestedPlatformsList = Array.isArray(requestedPlatforms)
      ? requestedPlatforms
      : (campaign.settings?.platforms || []);
    const finalPlatforms = requestedPlatformsList;

    // Assign optimal times to posting dates considering:
    // - Platform-specific optimal engagement times
    // - Existing scheduled posts (avoid conflicts)
    // - Distribution across different times of day
    const postingDates = assignOptimalTimesToDates(
      rawPostingDates,
      finalPlatforms,
      existingPosts
    );

    // Try to fetch website content
    const websiteContent = await fetchWebsiteContent(workspaceId);
    const baseBrandContext = buildBrandContext(brandDna);
    const brandContext = {
      ...baseBrandContext,
      knowledgeBase: knowledgeBaseData,
    };

    // Build target audience context
    const targetAudienceContext = {
      description: campaign.settings?.targetAudience || '',
      demographics: {
        ageRange: campaign.settings?.ageRange?.join(', ') || '',
        gender: campaign.settings?.gender || '',
        location: campaign.settings?.location?.join(', ') || '',
        incomeLevel: campaign.settings?.incomeLevel || '',
        businessType: campaign.settings?.businessType || '',
      },
      psychographics: {
        painPoints: '',
        goals: '',
        interests: '',
        lifestyle: '',
        buyingMotivations: ''
      }
    };

    const safeToISOString = (date: unknown): string => {
      try {
        if (!date) return new Date().toISOString();
        let dateObj: Date;
        if (date instanceof Date) {
          dateObj = date;
        } else if (typeof date === 'string') {
          dateObj = new Date(date);
        } else if (typeof date === 'object' && 'toDate' in date && typeof (date as { toDate: () => Date }).toDate === 'function') {
          dateObj = (date as { toDate: () => Date }).toDate();
        } else {
          return new Date().toISOString();
        }
        if (isNaN(dateObj.getTime())) {
          return new Date().toISOString();
        }
        return dateObj.toISOString();
      } catch {
        return new Date().toISOString();
      }
    };

    // Prepare campaign context
    const campaignContext = {
      name: campaign.name,
      description: campaign.description || '',
      startDate: safeToISOString(campaign.startDate),
      endDate: safeToISOString(campaign.endDate),
      targetAudience: campaign.settings?.targetAudience || '',
      ageRange: Array.isArray(campaign.settings?.ageRange)
        ? campaign.settings.ageRange.join(', ')
        : '',
      gender: campaign.settings?.gender || '',
      location: Array.isArray(campaign.settings?.location)
        ? campaign.settings.location.join(', ')
        : '',
      incomeLevel: campaign.settings?.incomeLevel || '',
      businessType: campaign.settings?.businessType || '',
      keyMessages: campaign.settings?.keyMessages || '',
      additionalGuidance: campaign.settings?.additionalGuidance || campaign.settings?.doNotMention || '',
      contentPurpose: Array.isArray(campaign.settings?.contentPurpose)
        ? campaign.settings.contentPurpose.join(', ')
        : campaign.settings?.contentPurpose || '',
      contentPurposeArray: Array.isArray(campaign.settings?.contentPurpose)
        ? campaign.settings.contentPurpose
        : [],
      toneOfVoice: Array.isArray(campaign.settings?.toneOfVoice)
        ? campaign.settings.toneOfVoice.join(', ')
        : campaign.settings?.toneOfVoice || '',
      postingFrequency: campaign.settings?.postingFrequency || campaign.postFrequency || 'weekly',
      platforms: finalPlatforms.length > 0 ? finalPlatforms : (requestedPlatformsList || campaign.settings?.platforms || []),
      numberOfPosts: postingDates.length,
      language: campaign.settings?.language || 'en',
    };

    // Get campaign goals
    let campaignGoals: string[] = [];
    if (Array.isArray(campaign.settings?.contentPurpose) && campaign.settings.contentPurpose.length > 0) {
      campaignGoals = campaign.settings.contentPurpose
        .filter((p): p is string => typeof p === 'string' && p.trim() !== '');
    } else if (campaign.settings?.contentPurpose) {
      const contentPurposeStr = typeof campaign.settings.contentPurpose === 'string'
        ? campaign.settings.contentPurpose
        : String(campaign.settings.contentPurpose);
      campaignGoals = contentPurposeStr.split(',').map((p: string) => p.trim()).filter((p: string) => p.length > 0);
    }

    // Get available voices
    const availableVoices: string[] = Array.isArray(campaign.settings?.toneOfVoice) && campaign.settings.toneOfVoice.length > 0
      ? campaign.settings.toneOfVoice.filter((v): v is string => typeof v === 'string' && v.trim() !== '')
      : campaign.settings?.toneOfVoice
        ? typeof campaign.settings.toneOfVoice === 'string'
          ? [campaign.settings.toneOfVoice]
          : []
        : [];

    // Format platform media specs
    const platformMediaSpecs = formatPlatformMediaSpecsForPrompt(finalPlatforms);

    // Generate plan using Vertex AI
    const model = getVertexAIModel(TEXT_MODEL);

    const prompt = `You are a social media campaign strategist. Create a detailed campaign plan for ${brandContext.brandName}.

INFORMATION SOURCES:
${websiteContent?.source === 'vertex_search' && websiteContent.dataStoreId ? `
- Vertex AI Search: You have access to the brand's complete website via Vertex AI Search (datastore ID: ${websiteContent.dataStoreId}).
  Use it to find relevant brand information, products, services, or any details that help create a comprehensive campaign plan.
` : ''}
- Google Search: You have access to Google Search to find current, up-to-date information about:
  * Recent trends and developments in the industry
  * Current statistics and market data
  * Expert opinions and insights

CRITICAL RULE: You MUST ONLY use information from the sections below${websiteContent ? ', the website content/tool provided above' : ''}, and Google Search results. DO NOT invent, fabricate, or make up ANY information.

=== LANGUAGE REQUIREMENT (CRITICAL) ===
${planLanguage && planLanguage !== 'en' ? `
ALL GENERATED CONTENT MUST BE IN ${planLanguage === 'es' ? 'SPANISH (Español)' : planLanguage === 'fr' ? 'FRENCH (Français)' : planLanguage === 'de' ? 'GERMAN (Deutsch)' : planLanguage === 'pt' ? 'PORTUGUESE (Português)' : planLanguage === 'it' ? 'ITALIAN (Italiano)' : planLanguage.toUpperCase()}.
This includes:
- Campaign description
- Post focus descriptions (postFocus field)
- Topics for each post (topics field)
- Any other generated text content
` : 'Generate all content in English.'}

=== BRAND IDENTITY (REQUIRED - USE ONLY THESE VALUES) ===
- Brand Name: ${brandContext.brandName}

${brandContext.knowledgeBase?.products && brandContext.knowledgeBase.products.length > 0 ? `
=== BRAND PRODUCTS/SERVICES (USE THIS TO PROPOSE TOPICS) ===
${brandContext.knowledgeBase.products.map((product, idx) => `
${idx + 1}. ${product.name}
   - Description: ${product.description}
   ${product.keyFeatures && product.keyFeatures.length > 0 ? `- Key Features: ${product.keyFeatures.join(', ')}` : ''}
   ${product.pricing ? `- Pricing: ${product.pricing}` : ''}
`).join('')}
` : ''}

=== TARGET AUDIENCE (REQUIRED - USE ONLY THIS DESCRIPTION AND CHARACTERISTICS) ===
- Description: ${targetAudienceContext.description || campaignContext.targetAudience || 'Not provided'}
${targetAudienceContext.demographics.ageRange ? `- Age Range: ${targetAudienceContext.demographics.ageRange}` : ''}
${targetAudienceContext.demographics.gender ? `- Gender: ${targetAudienceContext.demographics.gender}` : ''}
${targetAudienceContext.demographics.location ? `- Location: ${targetAudienceContext.demographics.location}` : ''}

=== CONTENT GUIDELINES (REQUIRED - FOLLOW ONLY THESE) ===
${campaignContext.contentPurpose ? `- Content Purpose: ${campaignContext.contentPurpose}` : '- Content Purpose: Not provided'}
${campaignContext.toneOfVoice ? `- Tone of Voice: ${campaignContext.toneOfVoice}` : '- Tone of Voice: Not provided'}
${campaignContext.keyMessages ? `- Key Messages: ${campaignContext.keyMessages}` : '- Key Messages: Not provided'}
${campaignContext.additionalGuidance ? `- Additional Brand Guidance: ${campaignContext.additionalGuidance}` : '- Additional Brand Guidance: Not provided'}

CAMPAIGN DETAILS:
- Campaign Name: ${campaignContext.name}
${campaignContext.description ? `- Description: ${campaignContext.description}` : ''}
- Start Date: ${campaignContext.startDate}
- End Date: ${campaignContext.endDate}
- Posting Frequency: ${campaignContext.postingFrequency}
- Number of Posts: ${campaignContext.numberOfPosts}
- Platforms: ${campaignContext.platforms.join(', ')}

PLATFORM MEDIA SPECIFICATIONS:
${platformMediaSpecs}

POSTING DATES (${postingDates.length} dates):
${postingDates.map((date, idx) => `${idx + 1}. ${safeToISOString(date)}`).join('\n')}

EXISTING SCHEDULED POSTS (AVOID these exact date/time combinations):
${existingPosts.length > 0 ? existingPosts.map((post, idx) => {
      const postDate = post.scheduledFor instanceof Date ? post.scheduledFor : new Date(post.scheduledFor);
      const timeStr = postDate.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
      return `${idx + 1}. ${safeToISOString(post.scheduledFor)} (${timeStr}) on ${post.platforms.join(', ')}`;
    }).join('\n') : 'No existing posts - you have full flexibility with timing.'}

Create a strategic campaign plan with the following structure:

1. Campaign Goals: ${campaignContext.description ? `Use this exact description: "${campaignContext.description}"` : 'A brief description of the campaign and approach.'}

2. Post Schedule: For each of the ${campaignContext.numberOfPosts} posting dates, provide labels/categories:
   - scheduledFor: ISO date string (must match one of the posting dates)
   - suggestedTime: HH:MM format
   - platforms: Array of platform names from: ${campaignContext.platforms.join(', ')}
   - targetAudience: Array of 1-2 specific audience segments
   - primaryPurpose: Array of 1-2 purposes from campaign goals
   - toneOfVoice: Array of 1-2 tones
   - goal: REQUIRED - Single goal value (string, not array)
     ${campaignGoals.length > 0 ? `CRITICAL: Use these exact goals and distribute evenly: ${campaignGoals.map(g => `"${g}"`).join(', ')}` : ''}
   - voice: REQUIRED - Single voice value (string, not array)
     ${availableVoices.length > 0 ? `CRITICAL: Use one of these exact voices: ${availableVoices.map(v => `"${v}"`).join(', ')}` : ''}
   - postFocus: A 1-2 sentence description of what this specific post should focus on
   - topics: Array of 3-5 specific topics for this post focus

Return your response as a JSON object with this exact structure:
{
  "description": "Overall campaign description...",
  "posts": [
    {
      "scheduledFor": "2024-01-15T08:00:00.000Z",
      "suggestedTime": "08:00",
      "platforms": ["linkedin"],
      "targetAudience": ["Young professionals"],
      "primaryPurpose": ["Educate"],
      "toneOfVoice": ["Professional"],
      "goal": "Educate",
      "voice": "Expert",
      "postFocus": "Educate young professionals about how our product solves their specific pain points",
      "topics": ["Product feature: Automated workflow", "Time-saving benefits", "ROI for small businesses"]
    }
  ]
}

IMPORTANT REQUIREMENTS:
- Create EXACTLY ${campaignContext.numberOfPosts} posts (one for each posting date)
- Each post should ONLY have labels/chips - NO descriptions or content (except postFocus which is a 1-2 sentence description)
- CRITICAL: Vary posting times across all posts - DO NOT use 09:00 for every post
- Each post must have a unique scheduledFor date matching one of the posting dates provided
${planLanguage && planLanguage !== 'en' ? `- LANGUAGE: Generate ALL text content (description, postFocus, topics) in ${planLanguage === 'es' ? 'SPANISH' : planLanguage.toUpperCase()}` : ''}
`;

    // Build tools
    const tools = buildToolsForGeneration({
      enableGoogleSearch: true,
      enableVertexAISearch: useGrounding && websiteContent?.source === 'vertex_search' && !!websiteContent.dataStoreId,
      vertexAISearchDataStoreId: websiteContent?.dataStoreId,
    });

    const generateConfig: {
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
      generationConfig: {
        temperature: number;
        maxOutputTokens: number;
        topP: number;
        topK: number;
      };
      tools?: Array<{ retrieval?: { vertexAiSearch?: { datastore: string } }; google_search?: Record<string, never> }>;
    } = {
      contents: [{
        role: 'user',
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        temperature: 0.8,
        maxOutputTokens: 8192,
        topP: 0.95,
        topK: 40,
      },
      tools,
    };

    // Add thinkingConfig for Gemini 3 Flash - use MINIMAL for faster responses
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (generateConfig as any).thinkingConfig = { thinkingLevel: 'MINIMAL' };

    // Use retry with exponential backoff for Vertex AI calls
    const result = await retryWithBackoff(
      async () => {
        const res = await model.generateContent(generateConfig);
        const text = res.response.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (!text) {
          throw new Error('No content generated from Gemini');
        }
        return res;
      },
      {
        maxRetries: 3,
        initialDelayMs: 2000,
        maxDelayMs: 30000,
        backoffMultiplier: 2,
        retryableErrors: (error: unknown) => {
          if (error instanceof Error) {
            const message = error.message.toLowerCase();
            return (
              message.includes('429') ||
              message.includes('rate limit') ||
              message.includes('resource exhausted') ||
              message.includes('500') ||
              message.includes('502') ||
              message.includes('503')
            );
          }
          return false;
        },
      }
    );

    const response = result.response;
    const generatedText = response.candidates?.[0]?.content?.parts?.[0]?.text || '';

    // Extract token usage
    const usageMetadata = response.usageMetadata;
    const promptTokens = usageMetadata?.promptTokenCount || 0;
    const outputTokens = usageMetadata?.candidatesTokenCount || 0;
    const creditsUsed = calculateCreditsFromTokens(promptTokens, outputTokens);

    // Parse JSON from response
    let planJson: CampaignPlan;
    try {
      const jsonMatch = generatedText.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/) || generatedText.match(/(\{[\s\S]*\})/);
      const jsonString = jsonMatch ? jsonMatch[1] : generatedText;
      planJson = JSON.parse(jsonString);

      if (!planJson.posts || planJson.posts.length === 0) {
        const planRecord = planJson as unknown as Record<string, unknown>;
        const altKeys = ['scheduled_posts', 'scheduledPosts', 'content', 'items', 'schedule'];
        for (const key of altKeys) {
          const altValue = planRecord[key];
          if (Array.isArray(altValue) && altValue.length > 0) {
            planJson.posts = altValue as typeof planJson.posts;
            break;
          }
        }
      }
    } catch (parseError) {
      console.error('[Campaign Plan Task] Failed to parse Gemini response:', parseError);
      // Create fallback plan
      const customPurposes = Array.isArray(campaign.settings?.contentPurpose) && campaign.settings.contentPurpose.length > 0
        ? campaign.settings.contentPurpose
        : campaign.settings?.contentPurpose
          ? [campaign.settings.contentPurpose]
          : [];
      const flattenedCustomPurposes = customPurposes.flat().filter((s): s is string => typeof s === 'string');
      const defaultPurposes: string[] = flattenedCustomPurposes.length > 0 ? flattenedCustomPurposes : ['Educate', 'Inspire'];

      const customTones = Array.isArray(campaign.settings?.toneOfVoice) && campaign.settings.toneOfVoice.length > 0
        ? campaign.settings.toneOfVoice
        : campaign.settings?.toneOfVoice
          ? [campaign.settings.toneOfVoice]
          : [];
      const flattenedCustomTones = customTones.flat().filter((s): s is string => typeof s === 'string');
      const defaultTones: string[] = flattenedCustomTones.length > 0 ? flattenedCustomTones : ['Professional', 'Friendly'];

      const fallbackPlatforms = requestedPlatforms || campaign.settings?.platforms || ['x'];
      planJson = {
        description: campaign.description || 'Campaign focusing on engaging the target audience with varied content formats.',
        posts: postingDates.map((date, idx) => ({
          scheduledFor: date.toISOString(),
          suggestedTime: getVariedPostingTime(idx, fallbackPlatforms),
          platforms: fallbackPlatforms,
          targetAudience: (() => {
            const campaignAudience = campaign.settings?.targetAudience;
            if (Array.isArray(campaignAudience) && campaignAudience.length > 0) {
              return campaignAudience;
            } else if (typeof campaignAudience === 'string' && campaignAudience.trim()) {
              return [campaignAudience.trim()];
            }
            return ['General audience'];
          })(),
          primaryPurpose: [defaultPurposes[idx % defaultPurposes.length]],
          toneOfVoice: [defaultTones[idx % defaultTones.length]],
          goal: campaignGoals.length > 0
            ? campaignGoals[idx % campaignGoals.length]
            : (defaultPurposes[idx % defaultPurposes.length] || ''),
          voice: availableVoices.length > 0
            ? availableVoices[idx % availableVoices.length]
            : (defaultTones[idx % defaultTones.length] || ''),
          postFocus: undefined,
          topics: undefined,
        })),
        estimatedPosts: postingDates.length,
      };
    }

    // Validate and enhance the plan
    const agreedPlatforms = finalPlatforms.length > 0 ? finalPlatforms : (requestedPlatformsList || campaign.settings?.platforms || ['x']);
    const customTones = Array.isArray(campaign.settings?.toneOfVoice) && campaign.settings.toneOfVoice.length > 0
      ? campaign.settings.toneOfVoice
      : campaign.settings?.toneOfVoice
        ? [campaign.settings.toneOfVoice]
        : [];
    const flattenedCustomTones = customTones.flat().filter((s): s is string => typeof s === 'string');
    const defaultTones: string[] = flattenedCustomTones.length > 0 ? flattenedCustomTones : ['Professional', 'Friendly'];
    const purposesToDistribute = campaignGoals;

    // Ensure posts array exists
    if (!planJson.posts || !Array.isArray(planJson.posts) || planJson.posts.length === 0) {
      planJson.posts = postingDates.map((date, idx) => ({
        scheduledFor: date.toISOString(),
        suggestedTime: getVariedPostingTime(idx, agreedPlatforms),
        platforms: agreedPlatforms,
        targetAudience: [campaign.settings?.targetAudience || 'General audience'],
        primaryPurpose: [purposesToDistribute[idx % purposesToDistribute.length]],
        toneOfVoice: [defaultTones[idx % defaultTones.length]],
        goal: campaignGoals.length > 0
          ? campaignGoals[idx % campaignGoals.length]
          : (purposesToDistribute[idx % purposesToDistribute.length] || ''),
        voice: availableVoices.length > 0
          ? availableVoices[idx % availableVoices.length]
          : (defaultTones[idx % defaultTones.length] || ''),
        postFocus: undefined,
        topics: undefined,
      }));
    }

    // Helper function to apply suggestedTime to a date
    const applyTimeToDate = (dateStr: string, timeStr: string): string => {
      try {
        const date = new Date(dateStr);
        if (isNaN(date.getTime())) return dateStr;

        const timeMatch = timeStr.match(/^(\d{1,2}):(\d{2})$/);
        if (timeMatch) {
          const hour = parseInt(timeMatch[1], 10);
          const minute = parseInt(timeMatch[2], 10);
          if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
            date.setHours(hour, minute, 0, 0);
          }
        }
        return date.toISOString();
      } catch {
        return dateStr;
      }
    };

    // Helper function to check if a time conflicts with existing posts
    const hasTimeConflict = (dateStr: string, platforms: string[]): boolean => {
      const postDate = new Date(dateStr);
      if (isNaN(postDate.getTime())) return false;

      for (const existing of existingPosts) {
        const existingDate = existing.scheduledFor instanceof Date
          ? existing.scheduledFor
          : new Date(existing.scheduledFor);

        if (isNaN(existingDate.getTime())) continue;

        const timeDiff = Math.abs(postDate.getTime() - existingDate.getTime());
        const thirtyMinutes = 30 * 60 * 1000;

        if (timeDiff < thirtyMinutes) {
          const platformsOverlap = platforms.some(p => existing.platforms.includes(p));
          if (platformsOverlap) {
            return true;
          }
        }
      }
      return false;
    };

    // Helper function to find a non-conflicting time using platform-specific optimal times
    const findNonConflictingTime = (dateStr: string, platforms: string[], startIdx: number): string => {
      const date = new Date(dateStr);
      if (isNaN(date.getTime())) return dateStr;

      // Get optimal times for the specific platforms
      const optimalTimes = getOptimalTimesForPlatforms(platforms);

      for (let i = 0; i < optimalTimes.length; i++) {
        const slotIdx = (startIdx + i) % optimalTimes.length;
        const timeSlot = optimalTimes[slotIdx];
        const testDate = new Date(date);
        testDate.setHours(timeSlot.hour, timeSlot.minute, 0, 0);
        const testDateStr = testDate.toISOString();

        if (!hasTimeConflict(testDateStr, platforms)) {
          return testDateStr;
        }
      }

      // If all optimal times conflict, try any available time slot
      for (let hour = 8; hour <= 21; hour++) {
        for (const minute of [0, 30]) {
          const testDate = new Date(date);
          testDate.setHours(hour, minute, 0, 0);
          const testDateStr = testDate.toISOString();

          if (!hasTimeConflict(testDateStr, platforms)) {
            return testDateStr;
          }
        }
      }

      return dateStr;
    };

    // Ensure all posts have required fields
    planJson.posts = planJson.posts.map((post, idx) => {
      const postPlatforms = Array.isArray(post.platforms) && post.platforms.length > 0
        ? post.platforms.filter(p => agreedPlatforms.includes(p))
        : agreedPlatforms;

      let scheduledFor = post.scheduledFor || postingDates[idx]?.toISOString() || new Date().toISOString();
      const finalPlatformsForPost = postPlatforms.length > 0 ? postPlatforms : agreedPlatforms;
      const suggestedTime = post.suggestedTime || getVariedPostingTime(idx, finalPlatformsForPost);

      scheduledFor = applyTimeToDate(scheduledFor, suggestedTime);
      if (hasTimeConflict(scheduledFor, finalPlatformsForPost)) {
        scheduledFor = findNonConflictingTime(scheduledFor, finalPlatformsForPost, idx);
      }

      return {
        scheduledFor,
        suggestedTime,
        platforms: postPlatforms.length > 0 ? postPlatforms : agreedPlatforms,
        targetAudience: (() => {
          if (Array.isArray(post.targetAudience) && post.targetAudience.length > 0) {
            return post.targetAudience;
          }
          const campaignAudience = campaign.settings?.targetAudience;
          if (Array.isArray(campaignAudience) && campaignAudience.length > 0) {
            return campaignAudience;
          } else if (typeof campaignAudience === 'string' && campaignAudience.trim()) {
            return [campaignAudience.trim()];
          }
          return ['General audience'];
        })(),
        primaryPurpose: (() => {
          if (Array.isArray(post.primaryPurpose) && post.primaryPurpose.length > 0) {
            const validPurposes = post.primaryPurpose.filter((p): p is string => {
              return typeof p === 'string' && p.trim() !== '';
            });
            if (validPurposes.length > 0) {
              return validPurposes.map((p: string) => {
                const trimmed = p.trim();
                const matched = purposesToDistribute.find(cp => cp.toLowerCase() === trimmed.toLowerCase());
                return matched || trimmed;
              });
            }
          }
          return [campaignGoals[idx % campaignGoals.length]];
        })(),
        toneOfVoice: Array.isArray(post.toneOfVoice) && post.toneOfVoice.length > 0
          ? post.toneOfVoice
          : [defaultTones[idx % defaultTones.length]],
        goal: (() => {
          if (typeof post.goal === 'string' && post.goal.trim() !== '') {
            return post.goal.trim();
          }
          const purposeValue = Array.isArray(post.primaryPurpose) && post.primaryPurpose.length > 0
            ? post.primaryPurpose[0]
            : typeof post.primaryPurpose === 'string'
              ? post.primaryPurpose
              : campaignGoals.length > 0
                ? campaignGoals[idx % campaignGoals.length]
                : '';
          return purposeValue || '';
        })(),
        voice: (() => {
          if (typeof post.voice === 'string' && post.voice.trim() !== '') {
            return post.voice.trim();
          }
          const toneValue = Array.isArray(post.toneOfVoice) && post.toneOfVoice.length > 0
            ? post.toneOfVoice[0]
            : typeof post.toneOfVoice === 'string'
              ? post.toneOfVoice
              : availableVoices.length > 0
                ? availableVoices[idx % availableVoices.length]
                : (defaultTones[idx % defaultTones.length] || '');
          return toneValue || '';
        })(),
        postFocus: typeof post.postFocus === 'string' && post.postFocus.trim() !== ''
          ? post.postFocus.trim()
          : undefined,
        topics: Array.isArray(post.topics) && post.topics.length > 0
          ? post.topics.filter((t): t is string => typeof t === 'string' && t.trim() !== '')
          : undefined,
      };
    });

    planJson.estimatedPosts = planJson.posts.length;
    planJson.description = planJson.description || campaign.description || 'Campaign focusing on engaging the target audience.';

    // Save plan to Firestore
    await adminDb.collection('campaign_plans').doc(campaignId).set({
      campaignId,
      workspaceId,
      userId,
      plan: planJson,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    // Update campaign status to 'completed'
    await adminDb.collection('campaigns').doc(campaignId).update({
      planGenerationStatus: 'completed',
      planGenerationError: null,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Record credits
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
          operation: 'campaign-plan',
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

    return NextResponse.json({
      success: true,
      plan: planJson,
    });

  } catch (error) {
    console.error('[Campaign Plan Task] Error generating campaign plan:', error);

    // Update campaign status to 'failed'
    try {
      await adminDb.collection('campaigns').doc(campaignId).update({
        planGenerationStatus: 'failed',
        planGenerationError: error instanceof Error ? error.message : 'Failed to generate campaign plan',
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (updateError) {
      console.error('[Campaign Plan Task] Error updating campaign status to failed:', updateError);
    }

    // Return 500 for transient errors - Cloud Tasks will retry
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to generate campaign plan' },
      { status: 500 }
    );
  }
}
