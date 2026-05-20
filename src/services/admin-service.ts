import { getAdminDb, admin } from '@/lib/firebase-admin';
import { firestoreCache } from '@/lib/cache/firestore-cache';
import type { ScheduledPost, SocialAccount, VoiceProfile, Workspace } from '@/types/database';

const adminDb = getAdminDb();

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
  return snapshot.docs
    .filter((doc) => !doc.data().deletedAt)
    .map((doc) => {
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
  let totalCount = 0;

  for (const doc of snapshot.docs) {
    const data = doc.data();
    if (data.deletedAt) continue;
    totalCount++;
    const status = data.status || 'unknown';
    byStatus[status] = (byStatus[status] || 0) + 1;

    const platform = (data.platform as string | undefined) || '';
    if (platform) {
      byPlatform[platform] = (byPlatform[platform] || 0) + 1;
    }
  }

  return { totalCount, byStatus, byPlatform };
}

export interface CreateDraftPostInput {
  workspaceId: string;
  ownerId: string;
  text: string;
  accountId?: string;
  platform?: string;
  campaignId?: string;
  hashtags?: string[];
  goal?: string;
  voice?: string;
  postFocus?: string;
  scheduledFor?: Date;
}

/**
 * Create a draft post in Firestore (single-account model).
 */
export async function createDraftPost(input: CreateDraftPostInput): Promise<{ postId: string }> {
  const postData: Record<string, unknown> = {
    workspaceId: input.workspaceId,
    ownerId: input.ownerId,
    content: {
      text: input.text,
      hashtags: input.hashtags || [],
    },
    scheduledFor: admin.firestore.Timestamp.fromDate(input.scheduledFor || new Date()),
    status: 'draft',
    createdAt: admin.firestore.Timestamp.now(),
    updatedAt: admin.firestore.Timestamp.now(),
    createdBy: input.ownerId,
    updatedBy: input.ownerId,
  };
  if (input.accountId) postData.accountId = input.accountId;
  if (input.platform) postData.platform = input.platform;
  if (input.campaignId) postData.campaignId = input.campaignId;
  if (input.goal) postData.goal = input.goal;
  if (input.voice) postData.voice = input.voice;
  if (input.postFocus) postData.postFocus = input.postFocus;

  const ref = await adminDb.collection('posts').add(postData);
  return { postId: ref.id };
}

export interface UpdatePostInput {
  postId: string;
  text?: string;
  accountId?: string;
  platform?: string;
  campaignId?: string;
  hashtags?: string[];
  goal?: string;
  status?: 'draft' | 'scheduled';
  scheduledFor?: string;
  updatedBy: string;
}

/**
 * Update an existing post in Firestore (single-account model).
 */
export async function updatePostInWorkspace(input: UpdatePostInput): Promise<{ success: boolean }> {
  const updateData: Record<string, unknown> = {
    updatedAt: admin.firestore.Timestamp.now(),
    updatedBy: input.updatedBy,
  };

  if (input.text !== undefined) updateData['content.text'] = input.text;
  if (input.hashtags !== undefined) updateData['content.hashtags'] = input.hashtags;
  if (input.accountId !== undefined) updateData.accountId = input.accountId;
  if (input.platform !== undefined) updateData.platform = input.platform;
  if (input.campaignId !== undefined) updateData.campaignId = input.campaignId;
  if (input.goal !== undefined) updateData.goal = input.goal;
  if (input.status !== undefined) updateData.status = input.status;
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
