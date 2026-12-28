"use client"

import React, { createContext, useContext, useState, useEffect, useRef, ReactNode, useCallback } from 'react';
import { reportClientFailure } from '@/lib/client-failure';
import { auth } from '@/lib/firebase';
import { isPermissionDenied } from '@/lib/firestore-errors';
import { reportHandledError } from '@/lib/error-reporting';
import { useAuth } from '@/components/auth/auth-context';
import { DatabaseService, type PostsGlance } from '@/services/database-service';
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
  /**
   * What is known of the current workspace's posts while the first full read
   * is still on its way, on a page that asked for it (`startWorkspaceReads`).
   * `null` once the posts are here.
   */
  postsGlance: PostsGlance | null;
}

const WorkspaceContext = createContext<WorkspaceContextType | undefined>(undefined);

/**
 * Reads started before this provider mounts. It sits inside the auth guard,
 * which renders nothing under it until the subscription has answered, so the
 * workspace list, and the posts after it, used to wait for that round trip
 * and then for each other. `WorkspaceReadsHeadStart` (app-layout-client)
 * starts both as soon as the user is known, the posts from the workspace id in
 * the address. Each is taken once, by the first read it stands in for, and
 * only while fresh; a failed head start falls back to the ordinary read, which
 * reports its own failure.
 */
const HEAD_START_MS = 10_000;
type HeadStart<T> = { key: string; at: number; promise: Promise<T> };
let listHeadStart: HeadStart<Workspace[]> | null = null;
let postsHeadStart: HeadStart<ScheduledPost[]> | null = null;
let glanceHeadStart: HeadStart<PostsGlance> | null = null;

function startRead<T>(key: string, read: () => Promise<T>): HeadStart<T> {
  const promise = read();
  promise.catch(() => {
    // error-reporting: log-only — a head start only; the ordinary read runs again on a failure and reports that.
  });
  return { key, at: Date.now(), promise };
}

function takeRead<T>(hit: HeadStart<T> | null, key: string, read: () => Promise<T>): Promise<T> | null {
  if (!hit || hit.key !== key || Date.now() - hit.at >= HEAD_START_MS) return null;
  return hit.promise.catch(() => {
    // error-reporting: log-only — the ordinary read below reports its own failure.
    return read();
  });
}

/**
 * `glanceFirst`: for a page that lists no posts (Connections). It opens on the
 * glance (`postsGlance`), and the full read, which grows with the workspace,
 * follows it instead of competing with it for the connection.
 */
export function startWorkspaceReads(
  uid: string,
  workspaceId: string | null,
  { glanceFirst = false }: { glanceFirst?: boolean } = {}
): void {
  listHeadStart = startRead(uid, () => DatabaseService.getWorkspacesByUser(uid));
  glanceHeadStart = null;
  if (!workspaceId) return;
  const readPosts = () => DatabaseService.getScheduledPostsByWorkspace(workspaceId);
  if (!glanceFirst) {
    postsHeadStart = startRead(workspaceId, readPosts);
    return;
  }
  const glance = startRead(workspaceId, () => DatabaseService.getPostsGlance(workspaceId));
  glanceHeadStart = glance;
  const glanceDone = glance.promise.catch(() => {
    // error-reporting: log-only — the posts are read next either way, and that read reports its own failure.
  });
  postsHeadStart = startRead(workspaceId, () => glanceDone.then(readPosts));
}

function takePostsGlance(workspaceId: string): Promise<PostsGlance | null> | null {
  const hit = glanceHeadStart;
  glanceHeadStart = null;
  if (!hit || hit.key !== workspaceId || Date.now() - hit.at >= HEAD_START_MS) return null;
  return hit.promise.catch(() => {
    // error-reporting: log-only — without it the page waits for the posts, whose read reports its own failure.
    return null;
  });
}

function takeWorkspaceList(uid: string): Promise<Workspace[]> | null {
  const hit = listHeadStart;
  listHeadStart = null;
  return takeRead(hit, uid, () => DatabaseService.getWorkspacesByUser(uid));
}

function takeWorkspacePosts(workspaceId: string): Promise<ScheduledPost[]> | null {
  const hit = postsHeadStart;
  postsHeadStart = null;
  return takeRead(hit, workspaceId, () => DatabaseService.getScheduledPostsByWorkspace(workspaceId));
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { user, updateUserProfile } = useAuth();
  const [currentWorkspace, setCurrentWorkspaceState] = useState<Workspace | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [postsLoading, setPostsLoading] = useState(false);
  const [postsGlance, setPostsGlance] = useState<PostsGlance | null>(null);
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
      const first = loadedForUid.current !== user.uid;
      if (first) setLoading(true);

      // Fetch all workspaces for the user (the first time, the read started
      // early if there is one: `startWorkspaceReads`).
      // Less any this tab already left: a read that started before a delete
      // answered would put the deleted one back.
      const read = (first && takeWorkspaceList(user.uid)) || DatabaseService.getWorkspacesByUser(user.uid);
      const userWorkspaces = (await read).filter(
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
      let postsSettled = false;
      setPostsGlance(null);
      void takePostsGlance(workspace.id)?.then((glance) => {
        if (!postsSettled) setPostsGlance(glance);
      });
      try {
        // Fetch all posts for this workspace, or take the read started
        // early (`startWorkspaceReads`).
        const allPosts = await (takeWorkspacePosts(workspace.id) ?? DatabaseService.getScheduledPostsByWorkspace(workspace.id));
        setScheduledPosts(allPosts);
      } catch (error) {
        reportClientFailure(error, 'workspace_context.fetch_posts');
      } finally {
        postsSettled = true;
        setPostsGlance(null);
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
        postsGlance,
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
