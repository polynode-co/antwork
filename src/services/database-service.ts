import {
  collection,
  doc,
  getDoc as firestoreGetDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  type QuerySnapshot,
  Timestamp,
  setDoc as firestoreSetDoc
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { apiResponseError } from '@/lib/client-failure';
import {
  Workspace,
  ScheduledPost,
  UserHierarchy
} from '@/types/database';

/** What `updateWorkspace` sends; the server's `editWorkspace` takes the same fields. */
export interface WorkspaceEdit {
  name?: string;
  website?: string;
  logoUrl?: string;
  timezone?: string;
  preferredTimes?: string[];
  tagOutboundLinks?: boolean;
  /** Agency: hold every send for approval. Refused with `approvals_not_on_plan` without it. */
  requireApproval?: boolean;
}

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

/** See `DatabaseService.getPostsGlance`. */
export interface PostsGlance {
  workspaceId: string;
  /** The failed and the scheduled ones. */
  open: ScheduledPost[];
  hasPosts: boolean;
}

/**
 * The posts in a snapshot, less the deleted ones. One without `scheduledFor`
 * is left out too: the full read sorts by it, which already skips those.
 */
function livePosts(snapshot: QuerySnapshot): ScheduledPost[] {
  return snapshot.docs
    .filter((doc) => !doc.data().deletedAt && doc.data().scheduledFor !== undefined)
    .map((doc) => {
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

export class DatabaseService {
  // Workspace operations
  // `createWorkspace` used to live here. It created workspaces straight from the
  // browser, which meant the plan's workspace limit had nowhere to be enforced:
  // Firestore rules cannot count documents. Creation now goes through
  // POST /api/workspaces.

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
    } as Workspace;
  }


  // Scheduled Posts operations
  //
  // `createScheduledPost` used to live here. It wrote `status: 'scheduled'`
  // straight from the browser, which both bypassed the plan quota and skipped
  // minting a Cloud Task. It had no callers, and the /posts rules now reject
  // every client-side write.

  static async getScheduledPostsByWorkspace(workspaceId: string): Promise<ScheduledPost[]> {
    console.log('[DatabaseService] Fetching posts for workspaceId:', workspaceId);
    const q = query(
      collection(db, 'posts'),
      where('workspaceId', '==', workspaceId),
      orderBy('scheduledFor', 'asc')
    );
    
    const snapshot = await getDocs(q);
    console.log('[DatabaseService] Found', snapshot.docs.length, 'posts for workspace', workspaceId);
    const posts = livePosts(snapshot);
    console.log('[DatabaseService] Returning posts:', posts);
    return posts;
  }

  /**
   * What a page that lists no posts needs to know about them before it draws:
   * the failed ones (`FailedPostsBanner`), the scheduled ones (each account's
   * next post on Connections) and whether there are any at all. A few
   * documents where `getScheduledPostsByWorkspace` reads every post.
   */
  static async getPostsGlance(workspaceId: string): Promise<PostsGlance> {
    const mine = where('workspaceId', '==', workspaceId);
    const [open, some] = await Promise.all([
      getDocs(query(collection(db, 'posts'), mine, where('status', 'in', ['failed', 'scheduled']))),
      getDocs(query(collection(db, 'posts'), mine, limit(5))),
    ]);
    return { workspaceId, open: livePosts(open), hasPosts: livePosts(some).length > 0 };
  }

  // Hierarchy queries
  static async getUserHierarchy(userId: string): Promise<UserHierarchy> {
    const workspaces = await this.getWorkspacesByUser(userId);
    return {
      user: { id: userId } as unknown as UserHierarchy['user'],
      workspaces,
    };
  }

  // Update operations
  //
  // Through the server (`PATCH /api/workspace/[id]` → `editWorkspace`), the
  // function MCP `update_workspace` and the REST API use too, so every surface
  // refuses the same input and bumps `brandVersion` the same way. The browser
  // used to `updateDoc` the workspace itself; firestore.rules now deny that.
  //
  // Only the fields passed change; `logoUrl: ''` / `website: ''` clear them.
  // A refusal throws an Error carrying the server's `code` (`invalid_website`,
  // …), and a 403 carries `permission-denied`, as the client SDK's did.
  static async updateWorkspace(workspaceId: string, edit: WorkspaceEdit): Promise<void> {
    const user = auth.currentUser;
    if (!user) throw new Error('Not signed in');
    const token = await user.getIdToken();

    const body = Object.fromEntries(Object.entries(edit).filter(([, value]) => value !== undefined));
    const res = await fetch(`/api/workspace/${workspaceId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      // error-reporting: log-only — the body of a non-OK response may not be JSON;
      // the empty object feeds the message fallback below
      const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      const error = new Error(data.error || `Failed to update workspace (${res.status})`) as Error & { code?: string };
      // A plan refusal is a 403 too, but it is not a permission problem.
      if (res.status === 403 && data.code !== 'approvals_not_on_plan') error.code = 'permission-denied';
      else if (data.code) error.code = data.code;
      throw error;
    }
  }


  // Delete operations
  static async deleteWorkspace(workspaceId: string): Promise<void> {
    const user = auth.currentUser;
    if (!user) throw new Error('Not signed in');
    const token = await user.getIdToken();

    const res = await fetch(`/api/workspace/${workspaceId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!res.ok) {
      // error-reporting: log-only — the body of a non-OK response may not be JSON;
      // the empty object feeds the message fallback below
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
      };
      const error = new Error(
        body.error || `Failed to delete workspace (${res.status})`
      ) as Error & { code?: string };
      // Carried as a property rather than an Error subclass on purpose — see
      // lib/workspace-errors.ts. Callers branch on this to tell a deliberate
      // refusal (the only workspace) from a failure worth reporting.
      if (body.code) error.code = body.code;
      throw error;
    }
  }

  /** Reads the refusal code `deleteWorkspace` or `updateWorkspace` attaches, if there is one. */
  static workspaceErrorCode(error: unknown): string | undefined {
    if (typeof error !== 'object' || error === null) return undefined;
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }

  /**
   * Through the server's cascade, never a bare `deleteDoc`: a scheduled post
   * owns a Cloud Task that only `deletePostWithCascade` cancels. The composer
   * replaces a post it re-schedules with a fresh document and deletes the old
   * one; deleted from the client, the old task still fires and retries a
   * post that no longer exists.
   */
  static async deleteScheduledPost(postId: string): Promise<void> {
    const user = auth.currentUser;
    if (!user) throw new Error('Not signed in');
    const token = await user.getIdToken();

    const res = await fetch('/api/posts/delete', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ postId }),
    });
    // Already gone is what the caller wanted.
    if (!res.ok && res.status !== 404) {
      // The route's verdict (403, a refusal), so callers' `reportClientFailure`
      // counts it instead of filing it; the route reports its own defects.
      throw await apiResponseError(res, `Failed to delete post (${res.status})`);
    }
  }

  // Draft writes (`saveDraftPost`, `updateDraftIfPresent`) and
  // `updateScheduledPost` used to live here and write `posts` straight from the
  // browser. Every post write now goes through the server: the composer's
  // drafts through /api/posts/draft (`createPosts` / `updatePost`), and the
  // Firestore rules deny client writes to `posts`.

  static async getDraftPost(userId: string, workspaceId: string): Promise<ScheduledPost | null> {
    // The caller's own latest draft: `createdBy`, not `ownerId`, which is the
    // workspace owner who pays for every post in it, members' included.
    const q = query(
      collection(db, 'posts'),
      where('createdBy', '==', userId),
      where('workspaceId', '==', workspaceId),
      where('status', '==', 'draft')
    );
    
    const snapshot = await getDocs(q);

    const liveDrafts = snapshot.docs.filter(d => !d.data().deletedAt);
    if (liveDrafts.length === 0) return null;

    // Sort by updatedAt descending to get the most recent draft
    const sortedDrafts = liveDrafts.sort((a, b) => {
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

    return snapshot.docs
      .filter(doc => !doc.data().deletedAt)
      .map(doc => {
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

}
