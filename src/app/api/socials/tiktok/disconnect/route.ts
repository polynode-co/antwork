import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';

const adminDb = getAdminDb();

export async function POST(request: NextRequest) {
  try {
    const { userId, workspaceId } = await request.json();
    if (!userId || !workspaceId) {
      return NextResponse.json({ error: 'Missing userId or workspaceId' }, { status: 400 });
    }

    // Find all TikTok accounts for this workspace
    const accountsRef = adminDb.collection('social_accounts');
    const snapshot = await accountsRef
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'tiktok')
      .get();

    // Users can revoke access via TikTok settings if needed

    if (!snapshot.empty) {
      const batch = adminDb.batch();
      snapshot.docs.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();
    }

    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.tiktok': false,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error disconnecting TikTok:', error);
    return NextResponse.json({ error: 'Failed to disconnect' }, { status: 500 });
  }
}

















