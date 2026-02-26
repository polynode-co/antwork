import { getAdminDb, admin } from '@/lib/firebase-admin';
import { firestoreCache } from '@/lib/cache/firestore-cache';
import type { BrandDNA, Campaign, ScheduledPost, SocialAccount, VoiceProfile, Workspace, WorkspaceTopic } from '@/types/database';

const adminDb = getAdminDb();

/**
 * Get workspace brand DNA with caching
 */
export async function getWorkspaceBrandDNA(workspaceId: string): Promise<BrandDNA | null> {
  const cacheKey = `brand_dna:${workspaceId}`;
  const cached = firestoreCache.get<BrandDNA>(cacheKey);
  if (cached) return cached;

  const doc = await adminDb.collection('brand_dna').doc(workspaceId).get();
  if (!doc.exists) return null;

  const brandDna = doc.data() as BrandDNA;
  firestoreCache.set(cacheKey, brandDna);
  return brandDna;
}

/**
 * Get workspace posts
 */
export async function getWorkspacePosts(
  workspaceId: string,
  options?: { limit?: number; status?: string; orderBy?: string }
): Promise<ScheduledPost[]> {
  const { limit = 50, status, orderBy = 'scheduledFor' } = options || {};

  let query = adminDb
    .collection('posts')
    .where('workspaceId', '==', workspaceId)
    .orderBy(orderBy, 'desc')
    .limit(limit);

  if (status) {
    query = query.where('status', '==', status);
  }

  const snapshot = await query.get();
  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      ...data,
      // Serialize Firestore timestamps
      scheduledFor: data.scheduledFor?.toDate?.() || data.scheduledFor,
      createdAt: data.createdAt?.toDate?.() || data.createdAt,
      updatedAt: data.updatedAt?.toDate?.() || data.updatedAt,
    } as ScheduledPost;
  });
}

/**
 * Get workspace document with caching
 */
export async function getWorkspace(workspaceId: string): Promise<Workspace | null> {
  const cacheKey = `workspace:${workspaceId}`;
  const cached = firestoreCache.get<Workspace>(cacheKey);
  if (cached) return cached;

  const doc = await adminDb.collection('workspaces').doc(workspaceId).get();
  if (!doc.exists) return null;

  const workspace = doc.data() as Workspace;
  firestoreCache.set(cacheKey, workspace);
  return workspace;
}

/**
 * Get active social accounts for a workspace
 */
export async function getWorkspaceSocialAccounts(workspaceId: string): Promise<SocialAccount[]> {
  const snapshot = await adminDb
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('isActive', '==', true)
    .get();

  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      ...data,
      connectedAt: data.connectedAt?.toDate?.() || data.connectedAt,
      lastSyncAt: data.lastSyncAt?.toDate?.() || data.lastSyncAt,
      expiresAt: data.expiresAt?.toDate?.() || data.expiresAt,
      lastHealthCheckAt: data.lastHealthCheckAt?.toDate?.() || data.lastHealthCheckAt,
    } as SocialAccount;
  });
}

export interface PostStats {
  totalCount: number;
  byStatus: Record<string, number>;
  byPlatform: Record<string, number>;
}

/**
 * Get aggregated post stats for a workspace
 */
export async function getWorkspacePostStats(workspaceId: string): Promise<PostStats> {
  const snapshot = await adminDb
    .collection('posts')
    .where('workspaceId', '==', workspaceId)
    .get();

  const byStatus: Record<string, number> = {};
  const byPlatform: Record<string, number> = {};

  for (const doc of snapshot.docs) {
    const data = doc.data();
    const status = data.status || 'unknown';
    byStatus[status] = (byStatus[status] || 0) + 1;

    const platforms = data.platforms || [];
    for (const platform of platforms) {
      byPlatform[platform] = (byPlatform[platform] || 0) + 1;
    }
  }

  return { totalCount: snapshot.size, byStatus, byPlatform };
}

export interface CreateDraftPostInput {
  workspaceId: string;
  ownerId: string;
  text: string;
  platforms?: string[];
  hashtags?: string[];
  goal?: string;
  voice?: string;
  postFocus?: string;
  topicTitle?: string;
  scheduledFor?: Date;
}

/**
 * Create a draft post in Firestore
 */
export async function createDraftPost(input: CreateDraftPostInput): Promise<{ postId: string }> {
  const postData = {
    workspaceId: input.workspaceId,
    campaignId: null,
    ownerId: input.ownerId,
    content: {
      text: input.text,
      hashtags: input.hashtags || [],
    },
    scheduledFor: admin.firestore.Timestamp.fromDate(input.scheduledFor || new Date()),
    platforms: input.platforms || [],
    status: 'draft',
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    createdBy: input.ownerId,
    updatedBy: input.ownerId,
    ...(input.goal ? { goal: input.goal } : {}),
    ...(input.voice ? { voice: input.voice } : {}),
    ...(input.postFocus ? { postFocus: input.postFocus } : {}),
    ...(input.topicTitle ? { topicTitle: input.topicTitle } : {}),
  };

  const ref = await adminDb.collection('posts').add(postData);
  return { postId: ref.id };
}

/**
 * Get campaigns for a workspace
 */
export async function getWorkspaceCampaigns(
  workspaceId: string,
  options?: { limit?: number; status?: string }
): Promise<Campaign[]> {
  const { limit = 20, status } = options || {};

  let query = adminDb
    .collection('campaigns')
    .where('workspaceId', '==', workspaceId)
    .orderBy('createdAt', 'desc')
    .limit(limit);

  if (status) {
    query = query.where('status', '==', status);
  }

  const snapshot = await query.get();
  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      ...data,
      startDate: data.startDate?.toDate?.() || data.startDate,
      endDate: data.endDate?.toDate?.() || data.endDate,
      createdAt: data.createdAt?.toDate?.() || data.createdAt,
      updatedAt: data.updatedAt?.toDate?.() || data.updatedAt,
    } as Campaign;
  });
}

/**
 * Get workspace topics
 */
export async function getWorkspaceTopics(
  workspaceId: string,
  options?: { limit?: number; status?: string }
): Promise<WorkspaceTopic[]> {
  const { limit = 50, status } = options || {};

  const snapshot = await adminDb
    .collection('workspace_topics')
    .where('workspaceId', '==', workspaceId)
    .get();

  let topics = snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      ...data,
      createdAt: data.createdAt?.toDate?.() || data.createdAt,
      updatedAt: data.updatedAt?.toDate?.() || data.updatedAt,
    } as WorkspaceTopic;
  });

  if (status) {
    topics = topics.filter((t) => t.status === status);
  }

  // Sort by createdAt desc
  topics.sort((a, b) => {
    const aTime = a.createdAt instanceof Date ? a.createdAt.getTime() : 0;
    const bTime = b.createdAt instanceof Date ? b.createdAt.getTime() : 0;
    return bTime - aTime;
  });

  return topics.slice(0, limit);
}

export interface CreateTopicInput {
  workspaceId: string;
  createdBy: string;
  title: string;
  description?: string;
  contentType?: string;
  suggestedPlatforms?: string[];
  suggestedGoal?: string;
  suggestedVoice?: string;
  tags?: string[];
}

/**
 * Create a topic in Firestore
 */
export async function createTopicInWorkspace(input: CreateTopicInput): Promise<{ topicId: string }> {
  const topicData = {
    workspaceId: input.workspaceId,
    campaignId: null,
    title: input.title,
    description: input.description || '',
    contentType: input.contentType || '',
    suggestedPlatforms: input.suggestedPlatforms || [],
    suggestedGoal: input.suggestedGoal || '',
    suggestedVoice: input.suggestedVoice || '',
    tags: input.tags || [],
    status: 'idea',
    source: 'ai-brainstorm',
    postIds: [],
    createdBy: input.createdBy,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  const ref = await adminDb.collection('workspace_topics').add(topicData);
  return { topicId: ref.id };
}

export interface UpdatePostInput {
  postId: string;
  text?: string;
  platforms?: string[];
  hashtags?: string[];
  goal?: string;
  status?: 'draft' | 'scheduled';
  scheduledFor?: string;
  updatedBy: string;
}

/**
 * Update an existing post in Firestore
 */
export async function updatePostInWorkspace(input: UpdatePostInput): Promise<{ success: boolean }> {
  const updateData: Record<string, unknown> = {
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedBy: input.updatedBy,
  };

  if (input.text !== undefined) {
    updateData['content.text'] = input.text;
  }
  if (input.hashtags !== undefined) {
    updateData['content.hashtags'] = input.hashtags;
  }
  if (input.platforms !== undefined) {
    updateData.platforms = input.platforms;
  }
  if (input.goal !== undefined) {
    updateData.goal = input.goal;
  }
  if (input.status !== undefined) {
    updateData.status = input.status;
  }
  if (input.scheduledFor !== undefined) {
    updateData.scheduledFor = admin.firestore.Timestamp.fromDate(new Date(input.scheduledFor));
  }

  await adminDb.collection('posts').doc(input.postId).update(updateData);
  return { success: true };
}

/**
 * Delete a post from Firestore
 */
export async function deletePostFromWorkspace(postId: string): Promise<{ success: boolean }> {
  await adminDb.collection('posts').doc(postId).delete();
  return { success: true };
}

/**
 * Verify that a user is a member or owner of a workspace
 */
export async function verifyWorkspaceMembership(
  userId: string,
  workspaceId: string
): Promise<boolean> {
  const workspace = await getWorkspace(workspaceId);
  if (!workspace) return false;

  if (workspace.ownerId === userId) return true;

  const members = workspace.members || [];
  return members.includes(userId);
}

/**
 * Get completed voice profiles for a workspace.
 * Voice data is now stored inline on social accounts (voiceAnalysis field).
 */
export async function getWorkspaceVoiceProfiles(workspaceId: string): Promise<VoiceProfile[]> {
  const snapshot = await adminDb.collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('isActive', '==', true)
    .where('voiceProfileStatus', '==', 'completed')
    .get();

  if (snapshot.empty) return [];

  return snapshot.docs
    .filter(doc => doc.data().voiceAnalysis)
    .map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        platform: data.platform,
        accountName: data.accountName,
        accountHandle: data.accountHandle,
        voiceAnalysis: data.voiceAnalysis,
        voicePostCount: data.voicePostCount,
        lastVoiceSyncAt: data.lastVoiceSyncAt?.toDate?.() || data.lastVoiceSyncAt,
      } as VoiceProfile;
    });
}
