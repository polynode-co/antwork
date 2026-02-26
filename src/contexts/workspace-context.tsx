"use client"

import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { DatabaseService } from '@/services/database-service';
import { Workspace, ScheduledPost } from '@/types/database';

interface WorkspaceContextType {
  currentWorkspace: Workspace | null;
  workspaces: Workspace[];
  scheduledPosts: ScheduledPost[];
  setCurrentWorkspace: (workspace: Workspace | null) => void;
  refreshData: () => Promise<void>;
  refreshPosts: () => Promise<void>;
  updateWorkspaceSearchConfig: (searchConfig: Workspace['searchConfig']) => void;
  loading: boolean;
  postsLoading: boolean;
}

const WorkspaceContext = createContext<WorkspaceContextType | undefined>(undefined);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { user, updateUserProfile } = useAuth();
  const [currentWorkspace, setCurrentWorkspaceState] = useState<Workspace | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [postsLoading, setPostsLoading] = useState(false);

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

      // If we have a current workspace, also refresh its posts
      if (currentWorkspace) {
        try {
          setPostsLoading(true);
          const allPosts = await DatabaseService.getScheduledPostsByWorkspace(currentWorkspace.id);
          setScheduledPosts(allPosts);
        } catch (error) {
          console.error('Error refreshing posts:', error);
        } finally {
          setPostsLoading(false);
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
      setPostsLoading(true);
      const allPosts = await DatabaseService.getScheduledPostsByWorkspace(currentWorkspace.id);
      console.log('[WorkspaceContext] Fetched posts:', allPosts.length);
      setScheduledPosts(allPosts);
    } catch (error) {
      console.error('[WorkspaceContext] Error refreshing posts:', error);
    } finally {
      setPostsLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentWorkspace?.id, user?.uid]);

  const setCurrentWorkspace = useCallback(async (workspace: Workspace | null) => {
    setCurrentWorkspaceState(workspace);

    // Clear previous workspace data immediately to prevent showing old data
    setScheduledPosts([]);

    if (workspace && user?.uid) {
      try {
        // Save the last workspace ID to user profile for redirect after sign-in
        try {
          await updateUserProfile({ lastWorkspaceId: workspace.id });
        } catch (profileError) {
          // Don't block workspace switching if profile update fails
          console.error('Error updating last workspace ID:', profileError);
        }

        setPostsLoading(true);

        // Fetch all posts for this workspace
        const allPosts = await DatabaseService.getScheduledPostsByWorkspace(workspace.id);
        setScheduledPosts(allPosts);
      } catch (error) {
        console.error('Error fetching posts:', error);
      } finally {
        setPostsLoading(false);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, updateUserProfile]);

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
        workspaces,
        scheduledPosts,
        setCurrentWorkspace,
        refreshData,
        refreshPosts,
        updateWorkspaceSearchConfig,
        loading,
        postsLoading,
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
