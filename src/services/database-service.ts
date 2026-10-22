import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteField,
  getDoc as firestoreGetDoc,
  getDocs,
  query,
  where,
  orderBy,
  Timestamp,
  increment,
  setDoc as firestoreSetDoc
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { apiResponseError } from '@/lib/client-failure';
import {
  Workspace,
  ScheduledPost,
  UserHierarchy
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
  // minting a Cloud Task. It had no callers, and the tightened /posts rules now
  // reject a client-side create in any status but draft.

  static async getScheduledPostsByWorkspace(workspaceId: string): Promise<ScheduledPost[]> {
    console.log('[DatabaseService] Fetching posts for workspaceId:', workspaceId);
    const q = query(
      collection(db, 'posts'),
      where('workspaceId', '==', workspaceId),
      orderBy('scheduledFor', 'asc')
    );
    
    const snapshot = await getDocs(q);
    console.log('[DatabaseService] Found', snapshot.docs.length, 'posts for workspace', workspaceId);
    const posts = snapshot.docs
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
    console.log('[DatabaseService] Returning posts:', posts);
    return posts;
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
  // `undefined` values in `data` are dropped rather than sent to Firestore:
  // updateDoc() throws "Unsupported field value: undefined" if any field is
  // undefined, which used to surface as a generic save failure for e.g. a
  // brand-new workspace with no logoUrl yet. Pass `deleteFields` to actually
  // clear a field (e.g. removing the logo) via Firestore's deleteField().
  static async updateWorkspace(
    workspaceId: string,
    data: Partial<Workspace>,
    deleteFields: (keyof Workspace)[] = []
  ): Promise<void> {
    const docRef = doc(db, 'workspaces', workspaceId);
    const updateData: Record<string, unknown> = {
      updatedAt: Timestamp.now(),
      // Bump the brand-version counter so host-memory caches (keyed on
      // `brandVersion`) invalidate after any meaningful workspace edit.
      // OAuth-connection writes go through `bump_connections_modified_at`
      // server-side and skip this bump on purpose.
      brandVersion: increment(1),
    };
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) updateData[key] = value;
    }
    for (const field of deleteFields) {
      updateData[field as string] = deleteField();
    }

    await updateDoc(docRef, updateData);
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

  /** Reads the refusal code `deleteWorkspace` attaches, if there is one. */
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

  /**
   * Write a draft over an existing post, or report that it is gone.
   *
   * Returns false, without writing, when the post no longer exists. The
   * composer keeps post ids across async work, and the post can be deleted
   * underneath it: its own send deletes the draft it replaced, and MCP or
   * another tab can delete it too. Without the existence check the update
   * reached the rules with no `resource`, and a vanished draft filed
   * "Missing or insufficient permissions" as an `$exception`.
   */
  static async updateDraftIfPresent(
    userId: string,
    workspaceId: string,
    postId: string,
    draftData: Partial<ScheduledPost>
  ): Promise<boolean> {
    const now = Timestamp.now();
    const docRef = doc(db, 'posts', postId);
    const existingDraft = await firestoreGetDoc(docRef);
    if (!existingDraft.exists()) return false;
    const existingData = existingDraft.data();

    await updateDoc(docRef, removeUndefined({
      ...draftData,
      workspaceId,
      ownerId: userId,
      status: 'draft' as const,
      updatedAt: now,
      updatedBy: userId,
      // Preserve createdBy if it exists, otherwise set it
      createdBy: existingData?.createdBy || userId,
      createdAt: existingData?.createdAt || now,
    }));
    return true;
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
      const updated = await DatabaseService.updateDraftIfPresent(
        userId, workspaceId, options.updateDraftId, draftData,
      );
      if (!updated) {
        throw new Error('This draft no longer exists');
      }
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
