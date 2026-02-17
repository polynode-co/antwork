"use client"

import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { DatabaseService } from '@/services/database-service';
import { Workspace, Campaign, ScheduledPost, WorkspaceTopic } from '@/types/database';

interface WorkspaceContextType {
  currentWorkspace: Workspace | null;
  currentCampaign: Campaign | null;
  workspaces: Workspace[];
  campaigns: Campaign[];
  scheduledPosts: ScheduledPost[];
  workspaceTopics: WorkspaceTopic[];
  topicsLoading: boolean;
  setCurrentWorkspace: (workspace: Workspace | null) => void;
  setCurrentCampaign: (campaign: Campaign | null) => void;
  refreshData: () => Promise<void>;
  refreshPosts: () => Promise<void>;
  refreshTopics: () => Promise<void>;
  updateWorkspaceSearchConfig: (searchConfig: Workspace['searchConfig']) => void;
  loading: boolean;
  campaignsLoading: boolean;
}

const WorkspaceContext = createContext<WorkspaceContextType | undefined>(undefined);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { user, updateUserProfile } = useAuth();
  const [currentWorkspace, setCurrentWorkspaceState] = useState<Workspace | null>(null);
  const [currentCampaign, setCurrentCampaignState] = useState<Campaign | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledPost[]>([]);
  const [workspaceTopics, setWorkspaceTopics] = useState<WorkspaceTopic[]>([]);
  const [topicsLoading, setTopicsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [campaignsLoading, setCampaignsLoading] = useState(false);

  const refreshData = useCallback(async () => {
    if (!user?.uid) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      
      // Fetch all workspaces for the user
      const userWorkspaces = await DatabaseService.getWorkspacesByUser(user.uid);
      setWorkspaces(userWorkspaces);

      // Sync currentWorkspace with fresh data (e.g., after name/logo update from brand setup)
      if (currentWorkspace) {
        const updatedWorkspace = userWorkspaces.find(ws => ws.id === currentWorkspace.id);
        if (updatedWorkspace) {
          setCurrentWorkspaceState(updatedWorkspace);
        }
      }

      // If we have a current workspace, also refresh its campaigns and posts
      if (currentWorkspace) {
        try {
          setCampaignsLoading(true);
          const workspaceCampaigns = await DatabaseService.getCampaignsByWorkspace(currentWorkspace.id, user.uid);
          setCampaigns(workspaceCampaigns);
          
          // Fetch all posts for this workspace (including posts without campaigns)
          const allPosts = await DatabaseService.getScheduledPostsByWorkspace(currentWorkspace.id);
          setScheduledPosts(allPosts);

          // Fetch all topics for this workspace
          const topicsToken = await user.getIdToken();
          const allTopics = await DatabaseService.getTopicsByWorkspace(currentWorkspace.id, topicsToken);
          setWorkspaceTopics(allTopics);
        } catch (error) {
          console.error('Error refreshing campaigns:', error);
        } finally {
          setCampaignsLoading(false);
        }
      }

      // Note: We don't auto-select workspaces here to avoid infinite loops
      // The component using this context should handle workspace selection
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, currentWorkspace]);

  const refreshPosts = useCallback(async () => {
    if (!currentWorkspace?.id || !user?.uid) {
      console.log('[WorkspaceContext] refreshPosts skipped - no workspace or user');
      return;
    }
    
    console.log('[WorkspaceContext] refreshPosts called for workspace:', currentWorkspace.id);
    try {
      setCampaignsLoading(true);
      // Fetch all campaigns for this workspace
      const workspaceCampaigns = await DatabaseService.getCampaignsByWorkspace(currentWorkspace.id, user.uid);
      console.log('[WorkspaceContext] Fetched campaigns:', workspaceCampaigns.length);
      setCampaigns(workspaceCampaigns);
      
      // Fetch all posts for this workspace (including posts without campaigns)
      const allPosts = await DatabaseService.getScheduledPostsByWorkspace(currentWorkspace.id);
      console.log('[WorkspaceContext] Fetched posts:', allPosts.length);
      setScheduledPosts(allPosts);

      // Fetch all topics for this workspace
      const topicsToken = await user.getIdToken();
      const allTopics = await DatabaseService.getTopicsByWorkspace(currentWorkspace.id, topicsToken);
      setWorkspaceTopics(allTopics);
    } catch (error) {
      console.error('[WorkspaceContext] Error refreshing posts:', error);
    } finally {
      setCampaignsLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentWorkspace?.id, user?.uid]);

  const refreshTopics = useCallback(async () => {
    if (!currentWorkspace?.id || !user) return;
    try {
      setTopicsLoading(true);
      const topicsToken = await user.getIdToken();
      const allTopics = await DatabaseService.getTopicsByWorkspace(currentWorkspace.id, topicsToken);
      setWorkspaceTopics(allTopics);
    } catch (error) {
      console.error('[WorkspaceContext] Error refreshing topics:', error);
    } finally {
      setTopicsLoading(false);
    }
  }, [currentWorkspace?.id, user]);

  const setCurrentWorkspace = useCallback(async (workspace: Workspace | null) => {
    setCurrentWorkspaceState(workspace);
    
    // Clear previous workspace data immediately to prevent showing old data
    setCampaigns([]);
    setCurrentCampaignState(null);
    setScheduledPosts([]);
    setWorkspaceTopics([]);
    
    if (workspace && user?.uid) {
      try {
        // Save the last workspace ID to user profile for redirect after sign-in
        try {
          await updateUserProfile({ lastWorkspaceId: workspace.id });
        } catch (profileError) {
          // Don't block workspace switching if profile update fails
          console.error('Error updating last workspace ID:', profileError);
        }

        setCampaignsLoading(true);
        const workspaceCampaigns = await DatabaseService.getCampaignsByWorkspace(workspace.id, user.uid);
        setCampaigns(workspaceCampaigns);
        
        // Auto-select first campaign if available
        if (workspaceCampaigns.length > 0) {
          setCurrentCampaignState(workspaceCampaigns[0]);
        } else {
          setCurrentCampaignState(null);
        }
        
        // Fetch all posts for this workspace (including posts without campaigns)
        const allPosts = await DatabaseService.getScheduledPostsByWorkspace(workspace.id);
        setScheduledPosts(allPosts);

        // Fetch all topics for this workspace
        const topicsToken = await user.getIdToken();
        const allTopics = await DatabaseService.getTopicsByWorkspace(workspace.id, topicsToken);
        setWorkspaceTopics(allTopics);
      } catch (error) {
        console.error('Error fetching campaigns:', error);
      } finally {
        setCampaignsLoading(false);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, updateUserProfile]);

  const setCurrentCampaign = useCallback(async (campaign: Campaign | null) => {
    setCurrentCampaignState(campaign);
    // Note: We no longer fetch posts here since setCurrentWorkspace now loads all posts
    // This function is kept for potential future use cases where we need to track the current campaign
  }, []);

  // Update searchConfig in the current workspace (used when datastore status changes)
  const updateWorkspaceSearchConfig = useCallback((searchConfig: Workspace['searchConfig']) => {
    setCurrentWorkspaceState(prev => {
      if (!prev) return prev;
      return { ...prev, searchConfig };
    });
    // Also update in workspaces list
    setWorkspaces(prev => prev.map(ws =>
      ws.id === currentWorkspace?.id ? { ...ws, searchConfig } : ws
    ));
  }, [currentWorkspace?.id]);

  // Initial data fetch - only run once when user changes
  useEffect(() => {
    if (user?.uid) {
      refreshData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  return (
    <WorkspaceContext.Provider
      value={{
        currentWorkspace,
        currentCampaign,
        workspaces,
        campaigns,
        scheduledPosts,
        workspaceTopics,
        topicsLoading,
        setCurrentWorkspace,
        setCurrentCampaign,
        refreshData,
        refreshPosts,
        refreshTopics,
        updateWorkspaceSearchConfig,
        loading,
        campaignsLoading,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (context === undefined) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return context;
}



