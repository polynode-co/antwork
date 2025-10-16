import { 
  collection, 
  doc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  getDoc, 
  getDocs, 
  query, 
  where, 
  orderBy,
  Timestamp,
  deleteField,
  onSnapshot,
  Unsubscribe
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import {
  Team,
  Project,
  Campaign,
  ScheduledPost,
  CreateTeamData,
  CreateProjectData,
  CreateCampaignData,
  CreateScheduledPostData,
  TeamWithProjects,
  ProjectWithCampaigns,
  CampaignWithPosts,
  UserHierarchy,
  TeamHierarchy,
  ProjectHierarchy
} from '@/types/database';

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
  // Teams (Businesses) operations
  static async createTeam(userId: string, data: CreateTeamData): Promise<string> {
    const teamData = removeUndefined({
      name: data.name,
      description: data.description,
      ownerId: userId,
      members: [userId],
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      settings: {
        allowMemberInvites: true,
        ...data.settings
      }
    });
    
    const docRef = await addDoc(collection(db, 'teams'), teamData);
    return docRef.id;
  }

  static async getTeamsByUser(userId: string): Promise<Team[]> {
    const q = query(
      collection(db, 'teams'),
      where('members', 'array-contains', userId),
      orderBy('createdAt', 'desc')
    );
    
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        createdAt: data.createdAt?.toDate?.() || new Date(),
        updatedAt: data.updatedAt?.toDate?.() || new Date()
      } as Team;
    });
  }

  static async getTeam(teamId: string): Promise<Team | null> {
    const docRef = doc(db, 'teams', teamId);
    const docSnap = await getDoc(docRef);
    
    if (!docSnap.exists()) return null;
    
    const data = docSnap.data();
    return {
      id: docSnap.id,
      ...data,
      createdAt: data.createdAt?.toDate?.() || new Date(),
      updatedAt: data.updatedAt?.toDate?.() || new Date()
    } as Team;
  }

  // Projects operations
  static async createProject(userId: string, data: CreateProjectData): Promise<string> {
    const projectData = removeUndefined({
      name: data.name,
      description: data.description,
      teamId: data.teamId,
      ownerId: userId,
      members: [userId],
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      settings: {
        socialMediaConnections: {
          x: false,
          linkedin: false,
          instagram: false,
          facebook: false,
          tiktok: false
        },
        ...data.settings
      }
    });
    
    const docRef = await addDoc(collection(db, 'projects'), projectData);
    return docRef.id;
  }

  static async getProjectsByTeam(teamId: string, userId: string): Promise<Project[]> {
    const q = query(
      collection(db, 'projects'),
      where('teamId', '==', teamId),
      where('members', 'array-contains', userId),
      orderBy('createdAt', 'desc')
    );
    
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        createdAt: data.createdAt?.toDate?.() || new Date(),
        updatedAt: data.updatedAt?.toDate?.() || new Date()
      } as Project;
    });
  }

  static async getProject(projectId: string): Promise<Project | null> {
    const docRef = doc(db, 'projects', projectId);
    const docSnap = await getDoc(docRef);
    
    if (!docSnap.exists()) return null;
    
    const data = docSnap.data();
    return {
      id: docSnap.id,
      ...data,
      createdAt: data.createdAt?.toDate?.() || new Date(),
      updatedAt: data.updatedAt?.toDate?.() || new Date()
    } as Project;
  }

  // Campaigns operations
  static async createCampaign(userId: string, data: CreateCampaignData): Promise<string> {
    const campaignData = removeUndefined({
      name: data.name,
      description: data.description,
      projectId: data.projectId,
      ownerId: userId,
      members: [userId],
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      status: 'draft' as const,
      settings: {
        postingFrequency: 'daily',
        ...data.settings
      }
    });
    
    const docRef = await addDoc(collection(db, 'campaigns'), campaignData);
    return docRef.id;
  }

  static async getCampaignsByProject(projectId: string, userId: string): Promise<Campaign[]> {
    const q = query(
      collection(db, 'campaigns'),
      where('projectId', '==', projectId),
      where('members', 'array-contains', userId),
      orderBy('createdAt', 'desc')
    );
    
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        createdAt: data.createdAt?.toDate?.() || new Date(),
        updatedAt: data.updatedAt?.toDate?.() || new Date()
      } as Campaign;
    });
  }

  static async getCampaign(campaignId: string): Promise<Campaign | null> {
    const docRef = doc(db, 'campaigns', campaignId);
    const docSnap = await getDoc(docRef);
    
    if (!docSnap.exists()) return null;
    
    const data = docSnap.data();
    return {
      id: docSnap.id,
      ...data,
      createdAt: data.createdAt?.toDate?.() || new Date(),
      updatedAt: data.updatedAt?.toDate?.() || new Date()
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
        scheduledFor: data.scheduledFor?.toDate?.() || new Date(),
        createdAt: data.createdAt?.toDate?.() || new Date(),
        updatedAt: data.updatedAt?.toDate?.() || new Date(),
        publishedAt: data.publishedAt?.toDate?.()
      } as ScheduledPost;
    });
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
          scheduledFor: data.scheduledFor?.toDate?.() || new Date(),
          createdAt: data.createdAt?.toDate?.() || new Date(),
          updatedAt: data.updatedAt?.toDate?.() || new Date(),
          publishedAt: data.publishedAt?.toDate?.()
        } as ScheduledPost;
      });
      callback(posts);
    });
  }

  // Hierarchy queries
  static async getUserHierarchy(userId: string): Promise<UserHierarchy> {
    const teams = await this.getTeamsByUser(userId);
    const teamsWithProjects: TeamWithProjects[] = [];
    
    for (const team of teams) {
      const projects = await this.getProjectsByTeam(team.id, userId);
      teamsWithProjects.push({ ...team, projects });
    }
    
    return {
      user: { id: userId } as unknown as UserHierarchy['user'],
      teams: teamsWithProjects
    };
  }

  static async getTeamHierarchy(teamId: string, userId: string): Promise<TeamHierarchy | null> {
    const team = await this.getTeam(teamId);
    if (!team) return null;
    
    const projects = await this.getProjectsByTeam(teamId, userId);
    const projectsWithCampaigns: ProjectWithCampaigns[] = [];
    
    for (const project of projects) {
      const campaigns = await this.getCampaignsByProject(project.id, userId);
      projectsWithCampaigns.push({ ...project, campaigns });
    }
    
    return {
      team,
      projects: projectsWithCampaigns
    };
  }

  static async getProjectHierarchy(projectId: string, userId: string): Promise<ProjectHierarchy | null> {
    const project = await this.getProject(projectId);
    if (!project) return null;
    
    const campaigns = await this.getCampaignsByProject(projectId, userId);
    const campaignsWithPosts: CampaignWithPosts[] = [];
    
    for (const campaign of campaigns) {
      const scheduledPosts = await this.getScheduledPostsByCampaign(campaign.id);
      campaignsWithPosts.push({ ...campaign, scheduledPosts });
    }
    
    return {
      project,
      campaigns: campaignsWithPosts
    };
  }

  // Update operations
  static async updateTeam(teamId: string, data: Partial<Team>): Promise<void> {
    const docRef = doc(db, 'teams', teamId);
    const updateData: Record<string, unknown> = {
      ...data,
      updatedAt: Timestamp.now()
    };
    
    // Handle logoUrl deletion - if empty string, use deleteField()
    if ('logoUrl' in data && data.logoUrl === '') {
      updateData.logoUrl = deleteField();
    }
    
    await updateDoc(docRef, updateData);
  }

  static async updateProject(projectId: string, data: Partial<Project>): Promise<void> {
    const docRef = doc(db, 'projects', projectId);
    await updateDoc(docRef, {
      ...data,
      updatedAt: Timestamp.now()
    });
  }

  static async updateCampaign(campaignId: string, data: Partial<Campaign>): Promise<void> {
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
  static async deleteTeam(teamId: string): Promise<void> {
    const docRef = doc(db, 'teams', teamId);
    await deleteDoc(docRef);
  }

  static async deleteProject(projectId: string): Promise<void> {
    const docRef = doc(db, 'projects', projectId);
    await deleteDoc(docRef);
  }

  static async deleteCampaign(campaignId: string): Promise<void> {
    const docRef = doc(db, 'campaigns', campaignId);
    await deleteDoc(docRef);
  }

  static async deleteScheduledPost(postId: string): Promise<void> {
    const docRef = doc(db, 'posts', postId);
    await deleteDoc(docRef);
  }
}
