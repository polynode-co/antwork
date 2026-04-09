import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { UserTag } from '@/types/database';

const adminDb = getAdminDb();

/** Extract @mentions from post text. Returns unique usernames (without @). */
export function extractMentionsFromText(text: string): string[] {
  if (!text) return [];
  // Match @username patterns — handles alphanumeric, underscores, dots, spaces in quotes
  const matches = text.match(/@([\w][\w.]*(?:\s[\w.]+)*)/g);
  if (!matches) return [];
  return Array.from(new Set(matches.map(m => m.slice(1).trim())));
}

/**
 * After a successful publish, upsert mentioned contacts into the workspace_contacts subcollection.
 * Extracts mentions from text and userTags, deduplicates, and increments usage counts.
 */
export async function saveMentionsAsContacts(
  workspaceId: string,
  text: string,
  userTags?: UserTag[],
  platform?: string
): Promise<void> {
  try {
    const contactsRef = adminDb
      .collection('workspaces')
      .doc(workspaceId)
      .collection('contacts');

    // Collect all mentioned names from text
    const textMentions = extractMentionsFromText(text);

    // Collect from userTags
    const tagMentions = (userTags || [])
      .filter(t => t.type !== 'photo_tag')
      .map(t => t.username);

    // Deduplicate
    const allMentions = Array.from(new Set(textMentions.concat(tagMentions)));

    if (allMentions.length === 0) return;

    for (const mention of allMentions) {
      // Find existing contact by displayName
      const existing = await contactsRef
        .where('displayName', '==', mention)
        .limit(1)
        .get();

      if (!existing.empty) {
        // Increment usage
        const docRef = existing.docs[0].ref;
        const updateData: Record<string, unknown> = {
          usageCount: admin.firestore.FieldValue.increment(1),
          lastUsedAt: admin.firestore.FieldValue.serverTimestamp(),
        };

        // If we have a userTag with platformId for this mention, merge it into handles
        const matchingTag = (userTags || []).find(
          t => t.username === mention && t.platformId
        );
        if (matchingTag && matchingTag.platform) {
          const existingData = existing.docs[0].data();
          const handles = existingData.handles || {};
          handles[matchingTag.platform] = {
            username: matchingTag.username,
            ...(matchingTag.platformId ? { platformId: matchingTag.platformId } : {}),
          };
          updateData.handles = handles;
        }

        await docRef.update(updateData);
      } else {
        // Create new contact from history
        const handles: Record<string, { username: string; platformId?: string }> = {};
        const matchingTag = (userTags || []).find(t => t.username === mention);

        if (matchingTag?.platform) {
          handles[matchingTag.platform] = {
            username: matchingTag.username,
            ...(matchingTag.platformId ? { platformId: matchingTag.platformId } : {}),
          };
        } else if (platform) {
          handles[platform] = { username: mention };
        }

        await contactsRef.add({
          displayName: mention,
          handles,
          source: 'history',
          usageCount: 1,
          lastUsedAt: admin.firestore.FieldValue.serverTimestamp(),
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }
  } catch (error) {
    // Don't fail the publish if contact saving fails
    console.error('Error saving mentions as contacts:', error);
  }
}
