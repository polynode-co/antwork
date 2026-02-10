import { DatabaseService } from '@/services/database-service';
import { ChatMessage } from '@/types/database';
import { getAuth } from 'firebase/auth';

/**
 * Sync chat history to Firestore
 * @param workspaceId - Workspace ID
 * @param postId - Post ID (required)
 * @param messages - Array of chat messages
 */
export async function syncChatHistoryToFirestore(
  workspaceId: string,
  postId: string,
  messages: ChatMessage[]
): Promise<void> {
  if (!postId) {
    throw new Error('postId is required for chat history');
  }

  const auth = getAuth();
  const user = auth.currentUser;
  
  if (!user) {
    throw new Error('User must be authenticated to sync chat history');
  }

  try {
    await DatabaseService.saveChatHistory(workspaceId, postId, messages, user.uid);
  } catch (error) {
    console.error('Error syncing chat history to Firestore:', error);
    throw error;
  }
}

/**
 * Load chat history from Firestore
 * @param workspaceId - Workspace ID
 * @param postId - Post ID (required)
 * @returns Array of chat messages or empty array if not found
 */
export async function loadChatHistoryFromFirestore(
  workspaceId: string,
  postId: string
): Promise<ChatMessage[]> {
  if (!postId) {
    throw new Error('postId is required for chat history');
  }

  try {
    const chatHistory = await DatabaseService.getChatHistory(workspaceId, postId);
    return chatHistory?.messages || [];
  } catch (error) {
    console.error('Error loading chat history from Firestore:', error);
    // Return empty array on error to allow fallback to localStorage
    return [];
  }
}

/**
 * Merge local and remote chat histories with conflict resolution
 * Uses remote version if timestamp is newer, otherwise uses local
 * @param local - Local chat messages
 * @param remote - Remote chat messages from Firestore
 * @param localTimestamp - Timestamp of local cache
 * @param remoteTimestamp - Timestamp of remote data
 * @returns Merged array of chat messages
 */
export function mergeChatHistories(
  local: ChatMessage[],
  remote: ChatMessage[],
  localTimestamp?: number,
  remoteTimestamp?: number
): ChatMessage[] {
  // If no remote data, use local
  if (remote.length === 0) {
    return local;
  }

  // If no local data, use remote
  if (local.length === 0) {
    return remote;
  }

  // Pick the base array (newer timestamp or more messages)
  let base: ChatMessage[];
  let other: ChatMessage[];
  if (localTimestamp && remoteTimestamp) {
    if (remoteTimestamp > localTimestamp) {
      base = remote;
      other = local;
    } else {
      base = local;
      other = remote;
    }
  } else {
    base = remote.length > local.length ? remote : local;
    other = remote.length > local.length ? local : remote;
  }

  // Preserve fields (like reasoning) from the other array that may be missing in the base.
  // This handles the case where Firestore data doesn't yet have reasoning but localStorage does.
  if (base.length === other.length) {
    return base.map((msg, i) => {
      const otherMsg = other[i];
      if (msg.role === 'assistant' && !msg.reasoning && otherMsg?.reasoning && msg.content === otherMsg.content) {
        return { ...msg, reasoning: otherMsg.reasoning };
      }
      return msg;
    });
  }

  return base;
}

/**
 * Check if local cache is fresh enough to use
 * @param localTimestamp - Timestamp of local cache
 * @param maxAgeMinutes - Maximum age in minutes (default: 5)
 * @returns true if cache is fresh, false otherwise
 */
export function shouldUseLocalCache(
  localTimestamp: number,
  maxAgeMinutes: number = 5
): boolean {
  if (!localTimestamp) {
    return false;
  }

  const now = Date.now();
  const maxAge = maxAgeMinutes * 60 * 1000; // Convert to milliseconds
  return (now - localTimestamp) < maxAge;
}
