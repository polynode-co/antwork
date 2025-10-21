"use client"

import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { DatabaseService } from '@/services/database-service';
import { Workspace, Campaign, ScheduledPost } from '@/types/database';

interface WorkspaceContextType {
  currentWorkspace: Workspace | null;
  currentCampaign: Campaign | null;
  workspaces: Workspace[];
  campaigns: Campaign[];
  scheduledPosts: ScheduledPost[];
  setCurrentWorkspace: (workspace: Workspace | null) => void;
  setCurrentCampaign: (campaign: Campaign | null) => void;
  refreshData: () => Promise<void>;
  refreshPosts: () => Promise<void>;
  loading: boolean;
  campaignsLoading: boolean;
}

const WorkspaceContext = createContext<WorkspaceContextType | undefined>(undefined);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [currentWorkspace, setCurrentWorkspaceState] = useState<Workspace | null>(null);
  const [currentCampaign, setCurrentCampaignState] = useState<Campaign | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledPost[]>([]);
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

      // Note: We don't auto-select workspaces here to avoid infinite loops
      // The component using this context should handle workspace selection
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      setLoading(false);
    }
  }, [user?.uid]);

  const refreshPosts = useCallback(async () => {
    if (!currentWorkspace?.id || !user?.uid) return;
    
    try {
      // Fetch all campaigns for this workspace
      const workspaceCampaigns = await DatabaseService.getCampaignsByWorkspace(currentWorkspace.id, user.uid);
      setCampaigns(workspaceCampaigns);
      
      // Fetch all posts for all campaigns in this workspace
      const allPosts: ScheduledPost[] = [];
      for (const campaign of workspaceCampaigns) {
        const posts = await DatabaseService.getScheduledPostsByCampaign(campaign.id);
        allPosts.push(...posts);
      }
      setScheduledPosts(allPosts);
    } catch (error) {
      console.error('Error refreshing posts:', error);
    }
  }, [currentWorkspace?.id, user?.uid]);

  const setCurrentWorkspace = useCallback(async (workspace: Workspace | null) => {
    setCurrentWorkspaceState(workspace);
    if (workspace && user?.uid) {
      try {
        setCampaignsLoading(true);
        const workspaceCampaigns = await DatabaseService.getCampaignsByWorkspace(workspace.id, user.uid);
        setCampaigns(workspaceCampaigns);
        
        // Auto-select first campaign if available
        if (workspaceCampaigns.length > 0) {
          setCurrentCampaignState(workspaceCampaigns[0]);
          const posts = await DatabaseService.getScheduledPostsByCampaign(workspaceCampaigns[0].id);
          setScheduledPosts(posts);
        } else {
          setCurrentCampaignState(null);
          setScheduledPosts([]);
        }
      } catch (error) {
        console.error('Error fetching campaigns:', error);
      } finally {
        setCampaignsLoading(false);
      }
    } else {
      setCampaigns([]);
      setCurrentCampaignState(null);
      setScheduledPosts([]);
    }
  }, [user?.uid]);

  const setCurrentCampaign = useCallback(async (campaign: Campaign | null) => {
    setCurrentCampaignState(campaign);
    if (campaign) {
      try {
        const posts = await DatabaseService.getScheduledPostsByCampaign(campaign.id);
        setScheduledPosts(posts);
      } catch (error) {
        console.error('Error fetching posts:', error);
      }
    } else {
      setScheduledPosts([]);
    }
  }, []);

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
        setCurrentWorkspace,
        setCurrentCampaign,
        refreshData,
        refreshPosts,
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



