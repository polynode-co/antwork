import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';

export interface UserInfo {
  id: string;
  displayName?: string;
  email?: string;
}

export class UserService {
  /**
   * Get user information by user ID
   */
  static async getUserById(userId: string): Promise<UserInfo | null> {
    try {
      const userRef = doc(db, 'users', userId);
      const userDoc = await getDoc(userRef);

      if (userDoc.exists()) {
        const data = userDoc.data();
        return {
          id: userId,
          displayName: data.displayName || data.firstName || data.email?.split('@')[0] || 'Unknown User',
          email: data.email
        };
      }

      return null;
    } catch (error) {
      console.error('Error fetching user:', error);
      return null;
    }
  }

  /**
   * Get multiple users by their IDs
   */
  static async getUsersByIds(userIds: string[]): Promise<Record<string, UserInfo>> {
    const users: Record<string, UserInfo> = {};
    
    // Fetch users in parallel
    const promises = userIds.map(async (userId) => {
      const user = await this.getUserById(userId);
      if (user) {
        users[userId] = user;
      }
    });

    await Promise.all(promises);
    return users;
  }

  /**
   * Get user display name by user ID (with fallback)
   */
  static async getUserDisplayName(userId: string): Promise<string> {
    const user = await this.getUserById(userId);
    return user?.displayName || 'Unknown User';
  }
}


