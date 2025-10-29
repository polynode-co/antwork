import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { storage } from '@/lib/firebase';

export class StorageService {
  /**
   * Upload a file to Firebase Storage
   * @param file The file to upload
   * @param path The path in storage (e.g., 'workspaces/workspace-id/logo.jpg')
   * @returns The download URL of the uploaded file
   */
  static async uploadFile(file: File, path: string): Promise<string> {
    const storageRef = ref(storage, path);
    
    await uploadBytes(storageRef, file);
    const downloadURL = await getDownloadURL(storageRef);
    
    return downloadURL;
  }

  /**
   * Delete a file from Firebase Storage
   * @param url The download URL of the file to delete
   */
  static async deleteFile(url: string): Promise<void> {
    try {
      // Extract the path from the download URL
      const pathMatch = url.match(/\/o\/(.+?)\?/);
      if (pathMatch && pathMatch[1]) {
        const path = decodeURIComponent(pathMatch[1]);
        const storageRef = ref(storage, path);
        await deleteObject(storageRef);
      }
    } catch (error) {
      console.error('Error deleting file:', error);
      // Don't throw error if file doesn't exist
    }
  }

  /**
   * Upload workspace logo
   * @param workspaceId The workspace ID
   * @param file The logo file
   * @returns The download URL of the uploaded logo
   */
  static async uploadWorkspaceLogo(workspaceId: string, file: File): Promise<string> {
    const fileName = `${Date.now()}-${file.name}`;
    const path = `workspaces/${workspaceId}/logo/${fileName}`;
    return this.uploadFile(file, path);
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
   * @returns The download URL of the uploaded file
   */
  static async uploadWorkspaceMedia(workspaceId: string, file: File): Promise<string> {
    const fileName = `${Date.now()}-${file.name}`;
    const path = `workspaces/${workspaceId}/media/${fileName}`;
    return this.uploadFile(file, path);
  }
}

