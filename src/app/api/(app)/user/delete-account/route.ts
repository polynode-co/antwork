import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { vertexSearchService } from '@/services/vertex-search-service';

/**
 * User-initiated account deletion endpoint
 * Allows users to delete their own account and all associated data
 */
export async function POST(request: NextRequest) {
  try {
    const { userId } = await request.json();

    if (!userId) {
      return NextResponse.json(
        { error: 'Missing userId parameter' },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const confirmationCode = generateConfirmationCode(userId);

    // Log the deletion request
    await db.collection('dataDeletionRequests').doc(confirmationCode).set({
      userId,
      confirmationCode,
      requestedAt: FieldValue.serverTimestamp(),
      status: 'pending',
      source: 'user-initiated',
    });

    // Delete user data from all collections
    await deleteAllUserData(userId);

    // Update deletion status
    await db.collection('dataDeletionRequests').doc(confirmationCode).update({
      status: 'completed',
      completedAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      success: true,
      confirmationCode,
      message: 'Account and all associated data have been deleted successfully',
    });

  } catch (error) {
    console.error('Error deleting user account:', error);
    return NextResponse.json(
      { error: 'Failed to delete account' },
      { status: 500 }
    );
  }
}

/**
 * Generate unique confirmation code for tracking deletion requests
 */
function generateConfirmationCode(userId: string): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `user_${userId}_${timestamp}_${random}`;
}

/**
 * Delete all user data from all collections
 */
async function deleteAllUserData(userId: string): Promise<void> {
  const db = getAdminDb();

  try {
    // Delete user account data
    await deleteUserAccountData(userId, db);
    
    // Delete user posts
    await deleteCollection(db, 'posts', 'userId', userId);
    
    // Delete user workspaces (with Vertex AI datastore cleanup)
    await deleteUserWorkspaces(userId, db);
    
    // Delete user campaigns
    await deleteCollection(db, 'campaigns', 'userId', userId);
    
    // Delete user feedback
    await deleteCollection(db, 'feedback', 'userId', userId);
    
    // Delete user subscriptions
    await deleteCollection(db, 'subscriptions', 'userId', userId);
    
    // Delete social accounts
    await deleteCollection(db, 'social_accounts', 'ownerId', userId);

    console.log(`Successfully deleted all data for user: ${userId}`);
  } catch (error) {
    console.error(`Error deleting data for user ${userId}:`, error);
    throw error;
  }
}

/**
 * Delete user account document and related settings
 */
async function deleteUserAccountData(userId: string, db: FirebaseFirestore.Firestore): Promise<void> {
  const batch = db.batch();
  
  // Delete user document
  const userRef = db.collection('users').doc(userId);
  batch.delete(userRef);

  // Delete user settings
  const settingsRef = db.collection('userSettings').doc(userId);
  batch.delete(settingsRef);

  // Delete user preferences
  const preferencesRef = db.collection('userPreferences').doc(userId);
  batch.delete(preferencesRef);

  await batch.commit();
}

/**
 * Delete user workspaces with proper cleanup of Vertex AI datastores
 */
async function deleteUserWorkspaces(userId: string, db: FirebaseFirestore.Firestore): Promise<void> {
  const workspacesQuery = await db.collection('workspaces')
    .where('ownerId', '==', userId)
    .get();

  // Delete each workspace individually to ensure proper cleanup
  for (const workspaceDoc of workspacesQuery.docs) {
    const workspaceData = workspaceDoc.data();
    const workspaceId = workspaceDoc.id;
    
    // Delete Vertex AI Search datastore if it exists
    try {
      const dataStoreId = workspaceData?.searchConfig?.dataStoreId;
      if (dataStoreId) {
        console.log(`[User Account Delete] Deleting Vertex AI datastore: ${dataStoreId} for workspace: ${workspaceId}`);
        await vertexSearchService.deleteDataStore(dataStoreId);
        console.log(`[User Account Delete] Successfully deleted Vertex AI datastore: ${dataStoreId}`);
      }
    } catch (error) {
      console.warn(`[User Account Delete] Error deleting Vertex AI datastore for workspace ${workspaceId}:`, error);
      // Continue with deletion even if datastore deletion fails
    }
    
    // Delete the workspace document
    await workspaceDoc.ref.delete();
  }
}

/**
 * Helper function to delete documents from a collection by field value
 */
async function deleteCollection(
  db: FirebaseFirestore.Firestore,
  collectionName: string,
  fieldName: string,
  fieldValue: string
): Promise<void> {
  const query = await db.collection(collectionName)
    .where(fieldName, '==', fieldValue)
    .get();

  if (query.empty) {
    return;
  }

  const batch = db.batch();
  query.docs.forEach(doc => {
    batch.delete(doc.ref);
  });

  await batch.commit();
}


