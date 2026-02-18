import { 
  collection, 
  doc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  getDoc as firestoreGetDoc, 
  getDocs, 
  query, 
  where, 
  orderBy,
  Timestamp,
  onSnapshot,
  Unsubscribe,
  setDoc as firestoreSetDoc
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import {
  Workspace,
  Campaign,
  ScheduledPost,
  CreateWorkspaceData,
  CreateCampaignData,
  CreateScheduledPostData,
  WorkspaceWithCampaigns,
  CampaignWithPosts,
  UserHierarchy,
  WorkspaceHierarchy,
  AIChatHistory,
  ChatMessage,
  AgentConversation,
  AgentConversationMessage
} from '@/types/database';

// Helper to parse Firestore dates (handles various formats including serialized timestamps from Cloud Run)
function parseFirestoreDate(date: unknown): Date | undefined {
  if (!date) return undefined;
  if (date instanceof Date) return date;
  // Check for toDate() method (Firestore Timestamp)
  if (typeof date === 'object' && date !== null && 'toDate' in date && typeof (date as { toDate: () => Date }).toDate === 'function') {
    return (date as { toDate: () => Date }).toDate();
  }
  // Check for seconds property (Firestore Timestamp serialized)
  if (typeof date === 'object' && date !== null && 'seconds' in date) {
    const ts = date as { seconds: number; nanoseconds?: number };
    return new Date(ts.seconds * 1000 + (ts.nanoseconds || 0) / 1000000);
  }
  // Check for _seconds property (Admin SDK format)
  if (typeof date === 'object' && date !== null && '_seconds' in date) {
    const ts = date as { _seconds: number; _nanoseconds?: number };
    return new Date(ts._seconds * 1000 + (ts._nanoseconds || 0) / 1000000);
  }
  // Try parsing as string or number
  if (typeof date === 'string' || typeof date === 'number') {
    const parsed = new Date(date);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  return undefined;
}

// Helper function to remove undefined values from objects (recursively)
function removeUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const result: Partial<T> = {};
  for (const key in obj) {
    const value = obj[key as keyof T];
    if (value !== undefined) {
      // If the value is a plain object (not an array, Date, or Timestamp), recursively clean it
      if (
        typeof value === 'object' && 
        value !== null && 
        !Array.isArray(value) &&
        value.constructor?.name !== 'Date' &&
        value.constructor?.name !== 'Timestamp'
      ) {
        result[key as keyof T] = removeUndefined(value as Record<string, unknown>) as unknown as T[keyof T];
      } else {
        result[key as keyof T] = value as T[keyof T];
      }
    }
  }
  return result;
}

export class DatabaseService {
  // Workspace operations
  static async createWorkspace(userId: string, data: CreateWorkspaceData): Promise<string> {
    // Note: Workspace limit checking is done server-side in the create workspace form/API
    const now = Timestamp.now();
    const workspaceData = removeUndefined({
      name: data.name,
      description: data.description,
      ownerId: userId,
      members: [userId],
      isActive: true,
      memberDetails: [
        {
          userId,
          role: 'owner',
          addedAt: now,
          addedBy: userId,
        }
      ],
      createdAt: now,
      updatedAt: now,
      settings: {
        allowMemberInvites: true,
        socialMediaConnections: {
          x: false,
          linkedin: false,
          facebook: false,
          threads: false
        },
        ...data.settings
      }
    });
    
    const docRef = await addDoc(collection(db, 'workspaces'), workspaceData);
    return docRef.id;
  }

  static async getWorkspacesByUser(userId: string): Promise<Workspace[]> {
    const q = query(
      collection(db, 'workspaces'),
      where('members', 'array-contains', userId),
      orderBy('createdAt', 'desc')
    );
    
    const snapshot = await getDocs(q);
    return snapshot.docs
      .filter(doc => doc.data().isActive !== false) // Filter out soft-deleted workspaces
      .map(doc => {
        const data = doc.data();
        return {
          id: doc.id,
          ...data,
          createdAt: parseFirestoreDate(data.createdAt) || new Date(),
          updatedAt: parseFirestoreDate(data.updatedAt) || new Date(),
          memberDetails: data.memberDetails?.map((m: {
            userId: string;
            role: string;
            addedAt: unknown;
            addedBy: string;
          }) => ({
            userId: m.userId,
            role: m.role,
            addedAt: m.addedAt && typeof m.addedAt === 'object' && 'toDate' in m.addedAt
              ? (m.addedAt as { toDate: () => Date }).toDate()
              : m.addedAt as Date,
            addedBy: m.addedBy,
          })) || [],
        } as Workspace;
      });
  }

  static async getDeletedWorkspacesByUser(userId: string): Promise<Workspace[]> {
    const q = query(
      collection(db, 'workspaces'),
      where('members', 'array-contains', userId),
      where('ownerId', '==', userId),
      where('isActive', '==', false)
    );

    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        createdAt: parseFirestoreDate(data.createdAt) || new Date(),
        updatedAt: parseFirestoreDate(data.updatedAt) || new Date(),
        deletedAt: parseFirestoreDate(data.deletedAt),
        purgeAfter: parseFirestoreDate(data.purgeAfter),
        memberDetails: data.memberDetails?.map((m: {
          userId: string;
          role: string;
          addedAt: unknown;
          addedBy: string;
        }) => ({
          userId: m.userId,
          role: m.role,
          addedAt: m.addedAt && typeof m.addedAt === 'object' && 'toDate' in m.addedAt
            ? (m.addedAt as { toDate: () => Date }).toDate()
            : m.addedAt as Date,
          addedBy: m.addedBy,
        })) || [],
      } as Workspace;
    });
  }

  static async getWorkspace(workspaceId: string): Promise<Workspace | null> {
    const docRef = doc(db, 'workspaces', workspaceId);
    const docSnap = await firestoreGetDoc(docRef);

    if (!docSnap.exists()) return null;

    const data = docSnap.data();
    // Return null for soft-deleted workspaces
    if (data.isActive === false) return null;

    return {
      id: docSnap.id,
      ...data,
      createdAt: parseFirestoreDate(data.createdAt) || new Date(),
      updatedAt: parseFirestoreDate(data.updatedAt) || new Date(),
      memberDetails: data.memberDetails?.map((m: {
        userId: string;
        role: string;
        addedAt: unknown;
        addedBy: string;
      }) => ({
        userId: m.userId,
        role: m.role,
        addedAt: m.addedAt && typeof m.addedAt === 'object' && 'toDate' in m.addedAt
          ? (m.addedAt as { toDate: () => Date }).toDate()
          : m.addedAt as Date,
        addedBy: m.addedBy,
      })) || [],
    } as Workspace;
  }


  // Campaigns operations
  static async createCampaign(userId: string, data: CreateCampaignData): Promise<string> {
    // New campaigns always start in 'planning' status
    // Status will be updated to 'in_review' when plan is approved and posts are generated
    const status: 'planning' | 'in_review' | 'scheduled' | 'running' | 'published' = 'planning'

    // Validate that dates are within 30 days from today (same as compose page schedule functionality)
    if (data.startDate || data.endDate) {
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const maxDate = new Date()
      maxDate.setHours(0, 0, 0, 0)
      maxDate.setDate(maxDate.getDate() + 30)

      if (data.startDate) {
        const startDateOnly = new Date(data.startDate)
        startDateOnly.setHours(0, 0, 0, 0)
        if (startDateOnly > maxDate) {
          throw new Error('Campaign start date cannot be more than 30 days from today')
        }
      }

      if (data.endDate) {
        const endDateOnly = new Date(data.endDate)
        endDateOnly.setHours(0, 0, 0, 0)
        if (endDateOnly > maxDate) {
          throw new Error('Campaign end date cannot be more than 30 days from today')
        }
      }
    }

    const campaignData = removeUndefined({
      name: data.name,
      description: data.description,
      workspaceId: data.workspaceId,
      ownerId: userId,
      members: [userId],
      startDate: data.startDate ? Timestamp.fromDate(data.startDate) : undefined,
      endDate: data.endDate ? Timestamp.fromDate(data.endDate) : undefined,
      postFrequency: data.postFrequency,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      status,
      planGenerationStatus: 'pending', // Initial status for background plan generation
      settings: {
        ...data.settings
      }
    });
    
    const docRef = await addDoc(collection(db, 'campaigns'), campaignData);
    return docRef.id;
  }

  static async getCampaignsByWorkspace(workspaceId: string, userId: string): Promise<Campaign[]> {
    const q = query(
      collection(db, 'campaigns'),
      where('workspaceId', '==', workspaceId),
      where('members', 'array-contains', userId),
      orderBy('createdAt', 'desc')
    );
    
    const snapshot = await getDocs(q);
    const campaigns = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        startDate: parseFirestoreDate(data.startDate),
        endDate: parseFirestoreDate(data.endDate),
        createdAt: parseFirestoreDate(data.createdAt) || new Date(),
        updatedAt: parseFirestoreDate(data.updatedAt) || new Date()
      } as Campaign;
    });

    // Update campaign statuses based on current date
    await this.updateCampaignStatuses(campaigns);
    
    return campaigns;
  }

  /**
   * Update campaign statuses based on current date
   */
  static async updateCampaignStatuses(campaigns: Campaign[]): Promise<void> {
    const now = new Date()
    const updates: Promise<void>[] = []

    for (const campaign of campaigns) {
      if (!campaign.startDate || !campaign.endDate) continue

      // Don't update workflow states (planning, in_review)
      // Only 'scheduled' and 'running' campaigns should be auto-updated based on dates
      // 'scheduled' campaigns should transition to 'running' when start date arrives
      if (campaign.status === 'planning' || campaign.status === 'in_review') {
        continue
      }

      let newStatus: Campaign['status'] = campaign.status
      
      if (now < campaign.startDate) {
        // Keep 'scheduled' as-is until start date arrives (don't reset to planning)
        // No status change needed
      } else if (now >= campaign.startDate && now <= campaign.endDate) {
        // Transition 'scheduled' to 'running' when start date arrives
        if (campaign.status === 'scheduled') {
          newStatus = 'running'
        }
      } else if (now > campaign.endDate) {
        // Transition 'scheduled' or 'running' to 'completed' when campaign ends
        if (campaign.status === 'scheduled' || campaign.status === 'running') {
          newStatus = 'completed'
        }
      }

      // Only update if status has changed
      if (newStatus !== campaign.status) {
        const campaignRef = doc(db, 'campaigns', campaign.id)
        updates.push(
          updateDoc(campaignRef, {
            status: newStatus,
            updatedAt: Timestamp.now()
          })
        )
      }
    }

    // Execute all updates in parallel
    if (updates.length > 0) {
      await Promise.all(updates)
    }
  }


  static async getCampaign(campaignId: string): Promise<Campaign | null> {
    const docRef = doc(db, 'campaigns', campaignId);
    const docSnap = await firestoreGetDoc(docRef);
    
    if (!docSnap.exists()) return null;
    
    const data = docSnap.data();
    return {
      id: docSnap.id,
      ...data,
      createdAt: parseFirestoreDate(data.createdAt) || new Date(),
      updatedAt: parseFirestoreDate(data.updatedAt) || new Date()
    } as Campaign;
  }

  // Scheduled Posts operations
  static async createScheduledPost(userId: string, data: CreateScheduledPostData): Promise<string> {
    const postData = {
      ...data,
      ownerId: userId,
      status: 'scheduled' as const,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now()
    };
    
    const docRef = await addDoc(collection(db, 'posts'), postData);
    return docRef.id;
  }

  static async getScheduledPostsByCampaign(campaignId: string): Promise<ScheduledPost[]> {
    const q = query(
      collection(db, 'posts'),
      where('campaignId', '==', campaignId),
      orderBy('scheduledFor', 'asc')
    );
    
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        scheduledFor: parseFirestoreDate(data.scheduledFor) || new Date(),
        createdAt: parseFirestoreDate(data.createdAt) || new Date(),
        updatedAt: parseFirestoreDate(data.updatedAt) || new Date(),
        publishedAt: parseFirestoreDate(data.publishedAt)
      } as ScheduledPost;
    });
  }

  static async getScheduledPostsByWorkspace(workspaceId: string): Promise<ScheduledPost[]> {
    console.log('[DatabaseService] Fetching posts for workspaceId:', workspaceId);
    const q = query(
      collection(db, 'posts'),
      where('workspaceId', '==', workspaceId),
      orderBy('scheduledFor', 'asc')
    );
    
    const snapshot = await getDocs(q);
    console.log('[DatabaseService] Found', snapshot.docs.length, 'posts for workspace', workspaceId);
    const posts = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        scheduledFor: parseFirestoreDate(data.scheduledFor) || new Date(),
        createdAt: parseFirestoreDate(data.createdAt) || new Date(),
        updatedAt: parseFirestoreDate(data.updatedAt) || new Date(),
        publishedAt: parseFirestoreDate(data.publishedAt)
      } as ScheduledPost;
    });
    console.log('[DatabaseService] Returning posts:', posts);
    return posts;
  }

  // Real-time listener for scheduled posts by campaign
  static subscribeToScheduledPostsByCampaign(
    campaignId: string,
    callback: (posts: ScheduledPost[]) => void
  ): Unsubscribe {
    const q = query(
      collection(db, 'posts'),
      where('campaignId', '==', campaignId),
      orderBy('scheduledFor', 'asc')
    );

    return onSnapshot(q, (snapshot) => {
      const posts = snapshot.docs.map(doc => {
        const data = doc.data();
        return {
          id: doc.id,
          ...data,
          scheduledFor: parseFirestoreDate(data.scheduledFor) || new Date(),
          createdAt: parseFirestoreDate(data.createdAt) || new Date(),
          updatedAt: parseFirestoreDate(data.updatedAt) || new Date(),
          publishedAt: parseFirestoreDate(data.publishedAt)
        } as ScheduledPost;
      });
      callback(posts);
    });
  }

  // Hierarchy queries
  static async getUserHierarchy(userId: string): Promise<UserHierarchy> {
    const workspaces = await this.getWorkspacesByUser(userId);
    const workspacesWithCampaigns: WorkspaceWithCampaigns[] = [];
    
    for (const workspace of workspaces) {
      const campaigns = await this.getCampaignsByWorkspace(workspace.id, userId);
      workspacesWithCampaigns.push({ ...workspace, campaigns });
    }
    
    return {
      user: { id: userId } as unknown as UserHierarchy['user'],
      workspaces: workspacesWithCampaigns
    };
  }

  static async getWorkspaceHierarchy(workspaceId: string, userId: string): Promise<WorkspaceHierarchy | null> {
    const workspace = await this.getWorkspace(workspaceId);
    if (!workspace) return null;
    
    const campaigns = await this.getCampaignsByWorkspace(workspaceId, userId);
    const campaignsWithPosts: CampaignWithPosts[] = [];
    
    for (const campaign of campaigns) {
      const scheduledPosts = await this.getScheduledPostsByCampaign(campaign.id);
      campaignsWithPosts.push({ ...campaign, scheduledPosts });
    }
    
    return {
      workspace,
      campaigns: campaignsWithPosts
    };
  }


  // Update operations
  static async updateWorkspace(workspaceId: string, data: Partial<Workspace>): Promise<void> {
    const docRef = doc(db, 'workspaces', workspaceId);
    const updateData: Record<string, unknown> = {
      ...data,
      updatedAt: Timestamp.now()
    };
    
    await updateDoc(docRef, updateData);
  }


  static async updateCampaign(campaignId: string, data: Partial<Campaign>): Promise<void> {
    // Validate that dates are within 30 days from today (same as compose page schedule functionality)
    if (data.startDate || data.endDate) {
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const maxDate = new Date()
      maxDate.setHours(0, 0, 0, 0)
      maxDate.setDate(maxDate.getDate() + 30)

      if (data.startDate) {
        const startDateOnly = new Date(data.startDate)
        startDateOnly.setHours(0, 0, 0, 0)
        if (startDateOnly > maxDate) {
          throw new Error('Campaign start date cannot be more than 30 days from today')
        }
      }

      if (data.endDate) {
        const endDateOnly = new Date(data.endDate)
        endDateOnly.setHours(0, 0, 0, 0)
        if (endDateOnly > maxDate) {
          throw new Error('Campaign end date cannot be more than 30 days from today')
        }
      }
    }

    const docRef = doc(db, 'campaigns', campaignId);
    await updateDoc(docRef, {
      ...data,
      updatedAt: Timestamp.now()
    });
  }

  static async updateScheduledPost(postId: string, data: Partial<ScheduledPost>): Promise<void> {
    const docRef = doc(db, 'posts', postId);
    await updateDoc(docRef, {
      ...data,
      updatedAt: Timestamp.now()
    });
  }

  // Delete operations
  static async deleteWorkspace(workspaceId: string): Promise<void> {
    // First, get all campaigns in this workspace
    const campaignsQuery = query(
      collection(db, 'campaigns'),
      where('workspaceId', '==', workspaceId)
    );
    const campaignsSnapshot = await getDocs(campaignsQuery);
    
    // Delete all posts and campaign plans for each campaign
    for (const campaignDoc of campaignsSnapshot.docs) {
      const campaignId = campaignDoc.id;
      
      // Get all posts for this campaign
      const postsQuery = query(
        collection(db, 'posts'),
        where('campaignId', '==', campaignId)
      );
      const postsSnapshot = await getDocs(postsQuery);
      
      // Delete each post
      for (const postDoc of postsSnapshot.docs) {
        await deleteDoc(doc(db, 'posts', postDoc.id));
      }
      
      // Delete the campaign plan if it exists
      try {
        const planDoc = await firestoreGetDoc(doc(db, 'campaign_plans', campaignId));
        if (planDoc.exists()) {
          await deleteDoc(doc(db, 'campaign_plans', campaignId));
        }
      } catch (planError) {
        console.error(`Error deleting campaign plan ${campaignId}:`, planError);
      }
      
      // Delete the campaign
      await deleteDoc(doc(db, 'campaigns', campaignId));
    }
    
    // Finally, delete the workspace itself
    const workspaceRef = doc(db, 'workspaces', workspaceId);
    await deleteDoc(workspaceRef);
  }


  static async deleteCampaign(campaignId: string): Promise<void> {
    // Delete the campaign plan if it exists
    try {
      const planDoc = await firestoreGetDoc(doc(db, 'campaign_plans', campaignId));
      if (planDoc.exists()) {
        await deleteDoc(doc(db, 'campaign_plans', campaignId));
      }
    } catch (planError) {
      console.error(`Error deleting campaign plan ${campaignId}:`, planError);
    }
    
    // Delete the campaign itself
    const docRef = doc(db, 'campaigns', campaignId);
    await deleteDoc(docRef);
  }

  static async deleteScheduledPost(postId: string): Promise<void> {
    const docRef = doc(db, 'posts', postId);
    await deleteDoc(docRef);
  }

  // Draft post operations (using posts collection with status='draft')
  static async saveDraftPost(
    userId: string, 
    workspaceId: string, 
    draftData: Partial<ScheduledPost>,
    options?: { createNew?: boolean; updateDraftId?: string }
  ): Promise<string> {
    const now = Timestamp.now();
    const data = removeUndefined({
      ...draftData,
      workspaceId,
      ownerId: userId,
      status: 'draft' as const,
      updatedAt: now,
      updatedBy: userId
    });

    // If explicitly creating a new draft, always create new
    if (options?.createNew) {
      const docData = {
        ...data,
        createdAt: now,
        createdBy: userId
      };
      const docRef = await addDoc(collection(db, 'posts'), docData);
      return docRef.id;
    }

    // If updating a specific draft ID, update that draft
    if (options?.updateDraftId) {
      const docRef = doc(db, 'posts', options.updateDraftId);
      // Get existing draft to preserve createdBy if it exists
      const existingDraft = await firestoreGetDoc(docRef);
      const existingData = existingDraft.data();
      
      // Preserve createdBy if it exists, otherwise set it
      const updateData = {
        ...data,
        createdBy: existingData?.createdBy || userId,
        createdAt: existingData?.createdAt || now
      };
      
      await updateDoc(docRef, removeUndefined(updateData));
      return options.updateDraftId;
    }

    // Default behavior: Check if a draft post already exists for this user and workspace
    // This maintains backward compatibility and handles auto-save scenarios
    const existingDraftQuery = query(
      collection(db, 'posts'),
      where('ownerId', '==', userId),
      where('workspaceId', '==', workspaceId),
      where('status', '==', 'draft')
    );
    
    const existingDrafts = await getDocs(existingDraftQuery);

    if (!existingDrafts.empty) {
      // Update the most recent draft post (for auto-save behavior)
      // Sort by updatedAt descending to get the most recent
      const sortedDrafts = existingDrafts.docs.sort((a, b) => {
        const aUpdated = a.data().updatedAt?.toMillis() || 0;
        const bUpdated = b.data().updatedAt?.toMillis() || 0;
        return bUpdated - aUpdated;
      });
      const draftId = sortedDrafts[0].id;
      const docRef = doc(db, 'posts', draftId);
      await updateDoc(docRef, data);
      return draftId;
    } else {
      // Create new draft post
      const docData = {
        ...data,
        createdAt: now,
        createdBy: userId
      };
      const docRef = await addDoc(collection(db, 'posts'), docData);
      return docRef.id;
    }
  }

  static async getDraftPost(userId: string, workspaceId: string): Promise<ScheduledPost | null> {
    const q = query(
      collection(db, 'posts'),
      where('ownerId', '==', userId),
      where('workspaceId', '==', workspaceId),
      where('status', '==', 'draft')
    );
    
    const snapshot = await getDocs(q);
    
    if (snapshot.empty) return null;
    
    // Sort by updatedAt descending to get the most recent draft
    const sortedDrafts = snapshot.docs.sort((a, b) => {
      const aUpdated = a.data().updatedAt?.toMillis() || 0;
      const bUpdated = b.data().updatedAt?.toMillis() || 0;
      return bUpdated - aUpdated;
    });
    
    const docSnap = sortedDrafts[0];
    const data = docSnap.data();
    
    return {
      id: docSnap.id,
      ...data,
      scheduledFor: parseFirestoreDate(data.scheduledFor) || new Date(),
      createdAt: parseFirestoreDate(data.createdAt) || new Date(),
      updatedAt: parseFirestoreDate(data.updatedAt) || new Date(),
      publishedAt: parseFirestoreDate(data.publishedAt)
    } as ScheduledPost;
  }

  static async getDraftPostsByWorkspace(workspaceId: string): Promise<ScheduledPost[]> {
    const q = query(
      collection(db, 'posts'),
      where('workspaceId', '==', workspaceId),
      where('status', '==', 'draft'),
      orderBy('updatedAt', 'desc')
    );
    
    const snapshot = await getDocs(q);
    
    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        scheduledFor: parseFirestoreDate(data.scheduledFor) || new Date(),
        createdAt: parseFirestoreDate(data.createdAt) || new Date(),
        updatedAt: parseFirestoreDate(data.updatedAt) || new Date(),
        publishedAt: parseFirestoreDate(data.publishedAt)
      } as ScheduledPost;
    });
  }

  // Generic document operations (for subcollections like brand profiles)
  static async getDoc(path: string) {
    const docRef = doc(db, path);
    return await firestoreGetDoc(docRef);
  }

  static async setDoc(path: string, data: Record<string, unknown>): Promise<void> {
    const docRef = doc(db, path);
    const docData = {
      ...data,
      updatedAt: Timestamp.now()
    };
    
    // Always use merge: true to prevent accidentally overwriting entire documents
    await firestoreSetDoc(docRef, docData, { merge: true });
  }

  // AI Chat History operations
  // Chat history has a 1:1 relationship with posts (postId is always required)
  
  /**
   * Get chat history for a specific post
   * @param workspaceId - Workspace ID
   * @param postId - Post ID (required)
   * @returns Chat history document or null if not found
   */
  static async getChatHistory(workspaceId: string, postId: string): Promise<AIChatHistory | null> {
    const chatId = `${workspaceId}_${postId}`;
    const docRef = doc(db, 'ai_chat_history', chatId);
    const docSnap = await firestoreGetDoc(docRef);
    
    if (!docSnap.exists()) {
      return null;
    }
    
    const data = docSnap.data();
    const messages = data.messages || [];
    
    
    return {
      id: docSnap.id,
      workspaceId: data.workspaceId,
      postId: data.postId,
      userId: data.userId,
      messages: messages,
      createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : new Date(data.createdAt),
      updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : new Date(data.updatedAt)
    };
  }

  /**
   * Save or update chat history for a post
   * @param workspaceId - Workspace ID
   * @param postId - Post ID (required)
   * @param messages - Array of chat messages
   * @param userId - User ID creating/updating the chat
   * @returns Chat history document ID
   */
  static async saveChatHistory(
    workspaceId: string, 
    postId: string, 
    messages: ChatMessage[],
    userId: string
  ): Promise<string> {
    const chatId = `${workspaceId}_${postId}`;
    const docRef = doc(db, 'ai_chat_history', chatId);
    const now = Timestamp.now();
    
    // Clean messages array: remove undefined fields from each message
    const cleanedMessages = messages.map(msg => {
      const cleaned: ChatMessage = {
        role: msg.role,
        content: msg.content
      };
      if (msg.reasoning !== undefined) cleaned.reasoning = msg.reasoning;
      if (msg.imageUrl !== undefined) cleaned.imageUrl = msg.imageUrl;
      if (msg.mode !== undefined) cleaned.mode = msg.mode;
      if (msg.mentionedPages !== undefined && msg.mentionedPages.length > 0) cleaned.mentionedPages = msg.mentionedPages;
      if (msg.citations !== undefined && msg.citations.length > 0) cleaned.citations = msg.citations;
      if (msg.status !== undefined) cleaned.status = msg.status;
      return cleaned;
    });
    
    
    // Check if document exists
    const docSnap = await firestoreGetDoc(docRef);
    
    if (docSnap.exists()) {
      // Update existing document
      await updateDoc(docRef, {
        messages: cleanedMessages,
        updatedAt: now
      });
    } else {
      // Create new document
      const chatData = removeUndefined({
        workspaceId,
        postId,
        userId,
        messages: cleanedMessages,
        createdAt: now,
        updatedAt: now
      });
      
      await firestoreSetDoc(docRef, chatData);
    }
    
    return chatId;
  }

  /**
   * Update chat history messages
   * @param chatId - Chat history document ID (format: workspaceId_postId)
   * @param messages - Array of chat messages
   */
  static async updateChatHistory(chatId: string, messages: ChatMessage[]): Promise<void> {
    const docRef = doc(db, 'ai_chat_history', chatId);
    
    // Clean messages array: remove undefined fields from each message
    const cleanedMessages = messages.map(msg => {
      const cleaned: ChatMessage = {
        role: msg.role,
        content: msg.content
      };
      if (msg.imageUrl !== undefined) cleaned.imageUrl = msg.imageUrl;
      if (msg.mode !== undefined) cleaned.mode = msg.mode;
      if (msg.mentionedPages !== undefined && msg.mentionedPages.length > 0) cleaned.mentionedPages = msg.mentionedPages;
      if (msg.citations !== undefined && msg.citations.length > 0) cleaned.citations = msg.citations;
      return cleaned;
    });
    
    await updateDoc(docRef, {
      messages: cleanedMessages,
      updatedAt: Timestamp.now()
    });
  }

  /**
   * Delete chat history
   * @param chatId - Chat history document ID (format: workspaceId_postId)
   */
  static async deleteChatHistory(chatId: string): Promise<void> {
    const docRef = doc(db, 'ai_chat_history', chatId);
    await deleteDoc(docRef);
  }

  // ─── Agent Conversations ──────────────────────────────────────────

  static async getAgentConversations(workspaceId: string): Promise<AgentConversation[]> {
    const q = query(
      collection(db, 'agent_conversations'),
      where('workspaceId', '==', workspaceId),
      orderBy('updatedAt', 'desc')
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        workspaceId: data.workspaceId,
        userId: data.userId,
        title: data.title,
        messages: data.messages || [],
        createdAt: parseFirestoreDate(data.createdAt) || new Date(),
        updatedAt: parseFirestoreDate(data.updatedAt) || new Date(),
      } as AgentConversation;
    });
  }

  static async getAgentConversation(conversationId: string): Promise<AgentConversation | null> {
    const docRef = doc(db, 'agent_conversations', conversationId);
    const docSnap = await firestoreGetDoc(docRef);
    if (!docSnap.exists()) return null;
    const data = docSnap.data();
    return {
      id: docSnap.id,
      workspaceId: data.workspaceId,
      userId: data.userId,
      title: data.title,
      messages: data.messages || [],
      createdAt: parseFirestoreDate(data.createdAt) || new Date(),
      updatedAt: parseFirestoreDate(data.updatedAt) || new Date(),
    } as AgentConversation;
  }

  static async createAgentConversation(
    workspaceId: string,
    userId: string,
    title: string,
    messages: AgentConversationMessage[]
  ): Promise<string> {
    const now = Timestamp.now();
    const data = removeUndefined({
      workspaceId,
      userId,
      title,
      messages,
      createdAt: now,
      updatedAt: now,
    });
    const docRef = await addDoc(collection(db, 'agent_conversations'), data);
    return docRef.id;
  }

  static async updateAgentConversation(
    conversationId: string,
    updates: { messages?: AgentConversationMessage[]; title?: string }
  ): Promise<void> {
    const docRef = doc(db, 'agent_conversations', conversationId);
    await updateDoc(docRef, removeUndefined({
      ...updates,
      updatedAt: Timestamp.now(),
    }));
  }

  static async deleteAgentConversation(conversationId: string): Promise<void> {
    const docRef = doc(db, 'agent_conversations', conversationId);
    await deleteDoc(docRef);
  }

  static subscribeToAgentConversations(
    workspaceId: string,
    callback: (conversations: AgentConversation[]) => void
  ): Unsubscribe {
    const q = query(
      collection(db, 'agent_conversations'),
      where('workspaceId', '==', workspaceId),
      orderBy('updatedAt', 'desc')
    );
    return onSnapshot(q, (snapshot) => {
      const conversations = snapshot.docs.map(d => {
        const data = d.data();
        return {
          id: d.id,
          workspaceId: data.workspaceId,
          userId: data.userId,
          title: data.title,
          messages: data.messages || [],
          createdAt: parseFirestoreDate(data.createdAt) || new Date(),
          updatedAt: parseFirestoreDate(data.updatedAt) || new Date(),
        } as AgentConversation;
      });
      callback(conversations);
    }, (error) => {
      console.error('[DatabaseService] agent_conversations subscription error:', error);
      callback([]);
    });
  }
}
