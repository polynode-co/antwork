import { initializeAdmin, getAdminStorage } from '@/lib/firebase-admin';

/**
 * Server-side only storage operations using Firebase Admin SDK
 * These methods bypass security rules and should only be used in API routes
 */
export class StorageAdminService {
  /**
   * Delete a file from Firebase Storage using Admin SDK (server-side only)
   * This bypasses security rules and should only be used in API routes
   * @param url The download URL of the file to delete
   */
  static async deleteFile(url: string): Promise<void> {
    try {
      initializeAdmin();
      const bucket = getAdminStorage().bucket();
      
      // Extract the path from the download URL
      // Format: https://firebasestorage.googleapis.com/v0/b/bucket-name/o/path%2Fto%2Ffile.png?alt=media&token=...
      const pathMatch = url.match(/\/o\/(.+?)(\?|$)/);
      if (pathMatch && pathMatch[1]) {
        const path = decodeURIComponent(pathMatch[1]);
        const file = bucket.file(path);
        
        // Check if file exists before trying to delete
        const [exists] = await file.exists();
        if (exists) {
          await file.delete();
          console.log(`[StorageAdminService] Deleted file: ${path}`);
        } else {
          console.log(`[StorageAdminService] File does not exist: ${path}`);
        }
      } else {
        console.warn(`[StorageAdminService] Could not extract path from URL: ${url}`);
      }
    } catch (error) {
      // error-reporting: log-only — an already-deleted or missing object is the
      // common case, and workspace deletion must continue regardless.
      console.error('[StorageAdminService] Error deleting file with admin SDK:', error);
    }
  }

  /**
   * Delete workspace logo using Admin SDK (server-side only)
   * @param logoUrl The URL of the logo to delete
   */
  static async deleteWorkspaceLogo(logoUrl: string): Promise<void> {
    return this.deleteFile(logoUrl);
  }

  /**
   * Delete all files in a workspace media directory using Admin SDK (server-side only)
   * @param workspaceId The workspace ID
   */
  static async deleteWorkspaceMedia(workspaceId: string): Promise<void> {
    try {
      initializeAdmin();
      const bucket = getAdminStorage().bucket();
      
      // Delete files from media directory
      const mediaPrefix = `workspaces/${workspaceId}/media/`;
      const [mediaFiles] = await bucket.getFiles({ prefix: mediaPrefix });
      
      // Delete files from logo directory (if exists)
      const logoPrefix = `workspaces/${workspaceId}/logo/`;
      const [logoFiles] = await bucket.getFiles({ prefix: logoPrefix });
      
      // Combine all files to delete
      const allFiles = [...mediaFiles, ...logoFiles];
      
      if (allFiles.length > 0) {
        await Promise.all(allFiles.map(file => file.delete()));
        console.log(`[StorageAdminService] Deleted ${allFiles.length} files from workspace ${workspaceId} (${mediaFiles.length} media, ${logoFiles.length} logos)`);
      }
    } catch (error) {
      // error-reporting: log-only — best-effort bulk cleanup; workspace
      // deletion must not be blocked by leftover objects.
      console.error('[StorageAdminService] Error deleting workspace media with admin SDK:', error);
    }
  }
}



