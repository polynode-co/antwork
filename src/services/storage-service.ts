import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { storage, auth } from '@/lib/firebase';
import { apiResponseError } from '@/lib/client-failure';
import { settledFileSize } from '@/lib/media/readable-file';
import { sendWithProgress } from '@/lib/media/send-with-progress';
import { UploadSessionGoneError, sendResumable } from '@/lib/media/resumable-upload';

/** A large file's Cloud Storage upload session, kept so a Retry resumes it (#3498). */
type ResumableSession = {
  workspaceId: string;
  size: number;
  sessionUrl: string;
  publicUrl: string;
};

/**
 * Sessions by the file being sent. A Retry passes the same `File` back, so it
 * finds its session here; a page reload starts over. Weak, so a file nobody
 * holds any more takes its session with it.
 */
const resumableSessions = new WeakMap<File, ResumableSession>();

/**
 * Client-side storage access.
 *
 * Workspace-scoped objects (`workspaces/<id>/media`, `workspaces/<id>/logo`)
 * are NOT written directly with the Firebase SDK. Storage Security Rules can
 * only authorize those writes by reading the workspace doc out of Firestore
 * via `firestore.get()`, and that cross-service lookup fails closed: uploads
 * can break with storage/unauthorized while the rules themselves look
 * correct. Authorization now happens server-side
 * (`/api/media/upload-url`, `/api/media/object`) and `storage.rules` denies
 * client writes under `workspaces/**`.
 *
 * User-scoped prefixes (`posts/<uid>`, `users/<uid>`) still go direct — those
 * rules match on `request.auth.uid` alone and never touch Firestore.
 */
export class StorageService {
  private static async authHeader(): Promise<Record<string, string>> {
    const user = auth.currentUser;
    if (!user) throw new Error('Must be signed in to upload media');
    return { Authorization: `Bearer ${await user.getIdToken()}` };
  }

  /**
   * Upload a file to Firebase Storage
   * @param file The file to upload
   * @param path The path in storage (e.g., 'posts/user-id/photo.jpg')
   * @returns The download URL of the uploaded file
   */
  static async uploadFile(file: File, path: string): Promise<string> {
    const storageRef = ref(storage, path);

    await uploadBytes(storageRef, file);
    const downloadURL = await getDownloadURL(storageRef);

    return downloadURL;
  }

  /**
   * Upload into a workspace prefix via a server-issued signed URL. The bytes go
   * straight from the browser to GCS, so large videos bypass Cloud Run's 32 MB
   * request cap.
   */
  private static async uploadViaSignedUrl(
    workspaceId: string,
    file: File,
    kind: 'media' | 'logo',
    signal?: AbortSignal,
    onProgress?: (loaded: number, total: number) => void
  ): Promise<string> {
    const contentType = file.type || 'application/octet-stream';
    // The bytes go out through XMLHttpRequest when someone is counting them:
    // fetch cannot report a request body's progress (#3386).
    const send = (url: string, method: 'PUT' | 'POST', headers: Record<string, string>) =>
      onProgress
        ? sendWithProgress(url, { method, headers, body: file, signal, onProgress })
        : fetch(url, { method, signal, headers, body: file });
    // Not `file.size` as it reads right now: Chrome asks the disk on every
    // read, and a file still being written reads 0 (#3061). Throws
    // `UnreadableFileError` for a file that stays empty.
    const size = await settledFileSize(file, { signal });
    // Every media file, whatever its size, so a dropped connection or a
    // paused upload carries on from the bytes the bucket holds (#3517). A logo
    // is small, set from Settings, and stays one PUT.
    const resumable = kind === 'media';

    // A Retry of a file whose session already took bytes carries on from the
    // last one the bucket holds (#3498).
    const held = resumable ? resumableSessions.get(file) : undefined;
    if (held && held.workspaceId === workspaceId && held.size === size) {
      try {
        await this.sendIntoSession(held, file, true, signal, onProgress);
        return held.publicUrl;
      } catch (error) {
        // error-reporting: log-only — a session that is gone starts over below;
        // anything else is rethrown for the caller to report.
        if ((error as { name?: unknown } | null)?.name !== 'UploadSessionGoneError') throw error;
        resumableSessions.delete(file);
      }
    }

    const res = await fetch('/api/media/upload-url', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', ...(await this.authHeader()) },
      body: JSON.stringify({
        workspaceId,
        fileName: file.name,
        contentType,
        size,
        kind,
        ...(resumable ? { resumable: true } : {}),
      }),
    });

    if (!res.ok) {
      // Our own route's verdict (too large, wrong type, not a member): typed so
      // `reportClientFailure` counts it instead of re-filing what the route
      // already decided.
      throw await apiResponseError(res, `Failed to authorize upload (${res.status})`);
    }

    const authorization = await res.json();

    if (authorization.mode === 'resumable') {
      const session: ResumableSession = {
        workspaceId,
        size,
        sessionUrl: authorization.sessionUrl,
        publicUrl: authorization.publicUrl,
      };
      // Kept past a failure, so Retry resumes it; and past success, so a
      // Retry after the library write failed finds the file complete and
      // sends nothing (`forgetResumableUpload` drops it once registered).
      resumableSessions.set(file, session);
      await this.sendIntoSession(session, file, false, signal, onProgress);
      return session.publicUrl;
    }

    // A server that cannot sign — a developer on a plain
    // `gcloud auth application-default login` credential, which is a user and
    // therefore unsignable — sends the bytes through itself instead. Deployed,
    // that branch does not exist: `upload-url` answers 500 rather than hiding a
    // real misconfiguration behind a slower path.
    if (authorization.mode === 'proxy') {
      const posted = await send(authorization.uploadPath, 'POST', {
        'Content-Type': contentType,
        'x-workspace-id': workspaceId,
        'x-file-name': file.name,
        'x-upload-kind': kind,
        ...(await this.authHeader()),
      });

      if (!posted.ok) {
        throw await apiResponseError(posted, `Upload failed (${posted.status})`);
      }

      const { publicUrl } = await posted.json();
      return publicUrl;
    }

    // Content-Type is bound into the v4 signature — it must match exactly.
    const put = await send(authorization.uploadUrl, 'PUT', { 'Content-Type': contentType });

    if (!put.ok) {
      throw new Error(`Upload failed (${put.status})`);
    }

    return authorization.publicUrl;
  }

  /** Send a file into its resumable session, asking our server where it stands when the bucket's reply hides it. */
  private static async sendIntoSession(
    session: ResumableSession,
    file: File,
    resumed: boolean,
    signal: AbortSignal | undefined,
    onProgress?: (loaded: number, total: number) => void
  ): Promise<void> {
    await sendResumable({
      sessionUrl: session.sessionUrl,
      file,
      resumed,
      signal: signal ?? new AbortController().signal,
      onProgress,
      queryOffset: async () => {
        const res = await fetch('/api/media/upload-session', {
          method: 'POST',
          signal,
          headers: { 'Content-Type': 'application/json', ...(await this.authHeader()) },
          body: JSON.stringify({ workspaceId: session.workspaceId, sessionUrl: session.sessionUrl, size: session.size }),
        });
        if (!res.ok) throw await apiResponseError(res, `Failed to read the upload session (${res.status})`);
        const status = await res.json();
        if (status.gone) throw new UploadSessionGoneError(410);
        return status.complete ? { complete: true } : { complete: false, offset: Number(status.offset) || 0 };
      },
    });
  }

  /**
   * Drop a file's resumable session once the file is in the library, so a
   * later upload of the same file makes a new object rather than pointing at
   * this one (which the library may since have deleted).
   */
  static forgetResumableUpload(file: File): void {
    resumableSessions.delete(file);
  }

  /**
   * Delete a file from Firebase Storage
   * @param url The download URL of the file to delete
   */
  static async deleteFile(url: string): Promise<void> {
    try {
      const pathMatch = url.match(/\/o\/(.+?)(\?|$)/);
      if (!pathMatch || !pathMatch[1]) return;
      const path = decodeURIComponent(pathMatch[1]);

      // Workspace objects are server-authorized; user-scoped ones go direct.
      if (path.startsWith('workspaces/')) {
        const res = await fetch(`/api/media/object?url=${encodeURIComponent(url)}`, {
          method: 'DELETE',
          headers: await this.authHeader(),
        });
        if (!res.ok) {
          // error-reporting: log-only — the body of a non-OK response may not be
          // JSON; the empty object feeds the message fallback below
          const detail = await res.json().catch(() => ({}));
          throw new Error(detail.error || `Failed to delete media (${res.status})`);
        }
        return;
      }

      await deleteObject(ref(storage, path));
    } catch (error) {
      // error-reporting: log-only — deleting an object that is already gone is
      // the expected case here.
      console.error('Error deleting file:', error);
    }
  }

  /**
   * Upload workspace logo
   * @param workspaceId The workspace ID
   * @param file The logo file
   * @returns The download URL of the uploaded logo
   */
  static async uploadWorkspaceLogo(workspaceId: string, file: File): Promise<string> {
    return this.uploadViaSignedUrl(workspaceId, file, 'logo');
  }

  /**
   * Delete workspace logo
   * @param logoUrl The URL of the logo to delete
   */
  static async deleteWorkspaceLogo(logoUrl: string): Promise<void> {
    return this.deleteFile(logoUrl);
  }

  /**
   * Upload post media file
   * @param userId The user ID who owns the post
   * @param file The media file
   * @returns The download URL of the uploaded file
   */
  static async uploadPostMedia(userId: string, file: File): Promise<string> {
    const fileName = `${Date.now()}-${file.name}`;
    const path = `posts/${userId}/${fileName}`;
    return this.uploadFile(file, path);
  }

  /**
   * Delete post media file
   * @param mediaUrl The URL of the media file to delete
   */
  static async deletePostMedia(mediaUrl: string): Promise<void> {
    return this.deleteFile(mediaUrl);
  }

  /**
   * Upload workspace media file
   * @param workspaceId The workspace ID
   * @param file The media file
   * @param options.signal Aborts the upload — compose aborts one that stops
   *   sending bytes, because a request with no deadline can hang with no error
   * @param options.onProgress Bytes sent so far; the stall watchdog and the
   *   progress the user sees both read it
   * @returns The download URL of the uploaded file
   */
  static async uploadWorkspaceMedia(
    workspaceId: string,
    file: File,
    options?: { signal?: AbortSignal; onProgress?: (loaded: number, total: number) => void }
  ): Promise<string> {
    return this.uploadViaSignedUrl(workspaceId, file, 'media', options?.signal, options?.onProgress);
  }
}
