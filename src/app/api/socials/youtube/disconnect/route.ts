import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';

const adminDb = getAdminDb();

export async function POST(request: NextRequest) {
  try {
    const { userId, workspaceId } = await request.json();

    if (!userId || !workspaceId) {
      return NextResponse.json(
        { error: 'Missing userId or workspaceId' },
        { status: 400 }
      );
    }

    // Find and deactivate YouTube accounts for this workspace
    const snapshot = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'youtube')
      .get();

    if (!snapshot.empty) {
      // Deactivate all YouTube accounts for this user using batch
      const batch = adminDb.batch();
      snapshot.docs.forEach((docSnap) => {
        batch.update(docSnap.ref, {
          isActive: false,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });
      await batch.commit();
    }

    // Update workspace settings
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.youtube': false,
      'settings.selectedSocialAccounts.youtube': admin.firestore.FieldValue.delete(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error disconnecting YouTube:', error);
    return NextResponse.json(
      { error: 'Failed to disconnect' },
      { status: 500 }
    );
  }
}

















