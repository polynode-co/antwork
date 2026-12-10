"use client"

import React, { createContext, useContext, useState, useEffect, useRef, ReactNode, useCallback } from 'react';
import { reportClientFailure } from '@/lib/client-failure';
import { auth } from '@/lib/firebase';
import { isPermissionDenied } from '@/lib/firestore-errors';
import { reportHandledError } from '@/lib/error-reporting';
import { useAuth } from '@/components/auth/auth-context';
import { DatabaseService } from '@/services/database-service';
import { Workspace, ScheduledPost } from '@/types/database';

interface WorkspaceContextType {
  currentWorkspace: Workspace | null;
  workspaces: Workspace[];
  scheduledPosts: ScheduledPost[];
  setCurrentWorkspace: (workspace: Workspace | null) => void;
  refreshData: () => Promise<void>;
  /** `quiet`: read the list again without the loading state (a background re-read). */
  refreshPosts: (options?: { quiet?: boolean }) => Promise<void>;
  /**
   * A workspace that no longer exists for this user (deleted here, or found
   * gone by a 404 in another tab): drop it from the list and make another one
   * current, in one render. The workspace layout then moves its page off the
   * id (`goneWorkspaceIds`) instead of reading it again.
   */
  leaveWorkspace: (workspaceId: string) => void;
  /** The ids `leaveWorkspace` dropped in this tab. */
  goneWorkspaceIds: ReadonlySet<string>;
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
  // The user whose workspaces have loaded at least once. `loading` means "no
  // list yet", not "a refresh is in flight": pages render a spinner in place of
  // their content while it is true, so a refresh that set it again unmounted
  // whatever had asked for the refresh. The first-account step's
  // WorkspaceNameField refreshes on mount, and from 2026-10-12 that was an
  // endless unmount/remount loop with a spinner on screen.
  const loadedForUid = useRef<string | null>(null);
  // Workspaces this tab has left (`leaveWorkspace`).
  const [goneWorkspaceIds, setGoneWorkspaceIds] = useState<ReadonlySet<string>>(() => new Set());
  const goneRef = useRef(new Set<string>());

  const refreshData = useCallback(async () => {
    if (!user?.uid) {
      setLoading(false);
      return;
    }

    try {
      if (loadedForUid.current !== user.uid) setLoading(true);

      // Fetch all workspaces for the user
      // Less any this tab already left: a read that started before a delete
      // answered would put the deleted one back.
      const userWorkspaces = (await DatabaseService.getWorkspacesByUser(user.uid)).filter(
        (ws) => !goneRef.current.has(ws.id)
      );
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
          // A read for a user who is no longer the signed-in one: Firebase
          // swaps the token first, so a refresh already in flight comes back
          // `permission-denied`, the rules working as written. An account switch with several
          // tabs open filed one per tab within a second. Same race as
          // `auth.fetch_user_profile`.
          if (!(isPermissionDenied(error) && auth.currentUser?.uid !== user.uid)) {
            reportClientFailure(error, 'workspace_context.refresh_posts');
          }
        } finally {
          setPostsLoading(false);
        }
      }

      // Note: We don't auto-select workspaces here to avoid infinite loops
      // The component using this context should handle workspace selection
    } catch (error) {
      // A workspace that fails to load is a broken app: the sidebar, the
      // calendar and the compose picker all render empty with no explanation.
      // Classified, because this runs on every mount — a Firestore
      // `permission-denied` is ours and still files; `unavailable` is the user's
      // connection and becomes a product event instead.
      reportClientFailure(error, 'workspace_context.fetch_workspaces');
    } finally {
      loadedForUid.current = user.uid;
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, currentWorkspace]);

  const refreshPosts = useCallback(async (options?: { quiet?: boolean }) => {
    if (!currentWorkspace?.id || !user?.uid) {
      console.log('[WorkspaceContext] refreshPosts skipped - no workspace or user');
      return;
    }
    // Passed straight as an event handler, `options` is the event: only a
    // literal `quiet: true` skips the loading state.
    const quiet = options?.quiet === true;

    console.log('[WorkspaceContext] refreshPosts called for workspace:', currentWorkspace.id);
    try {
      if (!quiet) setPostsLoading(true);
      const allPosts = await DatabaseService.getScheduledPostsByWorkspace(currentWorkspace.id);
      console.log('[WorkspaceContext] Fetched posts:', allPosts.length);
      setScheduledPosts(allPosts);
    } catch (error) {
      reportClientFailure(error, 'workspace_context.refresh_posts_manual');
    } finally {
      if (!quiet) setPostsLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentWorkspace?.id, user?.uid]);

  const setCurrentWorkspace = useCallback(async (workspace: Workspace | null) => {
    setCurrentWorkspaceState(workspace);

    // Clear previous workspace data immediately to prevent showing old data
    setScheduledPosts([]);

    if (workspace && user?.uid) {
      // Loading from the same tick the posts are cleared. It used to be set
      // only after the profile write below, so for that whole round trip a
      // page saw a workspace, zero posts and no load in flight, and drew its
      // "your posts will show up here" empty state over a full workspace
      // (reported 2026-10-24).
      setPostsLoading(true);
      // Save the last workspace ID to user profile for redirect after sign-in.
      // Not awaited: the posts do not depend on it.
      updateUserProfile({ lastWorkspaceId: workspace.id }).catch((profileError) => {
        // error-reporting: log-only — losing the remembered workspace only
        // costs a redirect on the next visit.
        console.error('Error updating last workspace ID:', profileError);
      });
      try {
        // Fetch all posts for this workspace
        const allPosts = await DatabaseService.getScheduledPostsByWorkspace(workspace.id);
        setScheduledPosts(allPosts);
      } catch (error) {
        reportClientFailure(error, 'workspace_context.fetch_posts');
      } finally {
        setPostsLoading(false);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, updateUserProfile]);

  // Deleting a workspace used to switch to the next one while the page was
  // still on the deleted id, and the layout, finding the deleted one still in
  // the list, switched straight back: every hook then re-read it and got 404s
  // (#3584). Dropping it from the list in the same render as the switch means
  // nothing reads it again. `goneRef` is the same set, read synchronously, so
  // the dozen components whose shared accounts read 404s at once switch once.
  const leaveWorkspace = useCallback((workspaceId: string) => {
    if (goneRef.current.has(workspaceId)) return;
    goneRef.current.add(workspaceId);
    setGoneWorkspaceIds(new Set(goneRef.current));
    setWorkspaces((prev) => prev.filter((ws) => ws.id !== workspaceId));
    if (currentWorkspace?.id === workspaceId) {
      const next = workspaces.find((ws) => !goneRef.current.has(ws.id)) ?? null;
      void setCurrentWorkspace(next);
    }
  }, [currentWorkspace?.id, workspaces, setCurrentWorkspace]);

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
        leaveWorkspace,
        goneWorkspaceIds,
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
