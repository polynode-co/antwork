import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';

const adminDb = getAdminDb();

export async function POST(request: NextRequest) {
  try {
    const { userId, projectId } = await request.json();

    if (!userId || !projectId) {
      return NextResponse.json(
        { error: 'Missing userId or projectId' },
        { status: 400 }
      );
    }

    // Find and delete LinkedIn accounts
    const snapshot = await adminDb.collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('platform', '==', 'linkedin')
      .get();

    if (!snapshot.empty) {
      // Delete all LinkedIn accounts for this user using batch
      const batch = adminDb.batch();
      snapshot.docs.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();
    }

    // Update project settings
    await adminDb.collection('projects').doc(projectId).update({
      'settings.socialMediaConnections.linkedin': false,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error disconnecting LinkedIn:', error);
    return NextResponse.json(
      { error: 'Failed to disconnect' },
      { status: 500 }
    );
  }
}
