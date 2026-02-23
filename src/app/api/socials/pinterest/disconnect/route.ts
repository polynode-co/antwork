import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

const adminDb = getAdminDb();

export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const authenticatedUserId = authResult.userId;

    const { workspaceId } = await request.json();

    // Use authenticated user ID
    const userId = authenticatedUserId;

    if (!workspaceId) {
      return NextResponse.json(
        { error: 'Missing workspaceId' },
        { status: 400 }
      );
    }

    // Find and deactivate Pinterest accounts for this workspace
    const snapshot = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'pinterest')
      .get();

    if (!snapshot.empty) {
      const accountIds = snapshot.docs.map(doc => doc.id);

      // Deactivate all Pinterest accounts for this user using batch
      const batch = adminDb.batch();
      snapshot.docs.forEach((docSnap) => {
        batch.update(docSnap.ref, {
          isActive: false,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });
      await batch.commit();

      // Clean up voice profiles and platform posts for disconnected accounts
      for (const accId of accountIds) {
        const vpSnap = await adminDb.collection('voice_profiles').where('socialAccountId', '==', accId).get();
        const ppSnap = await adminDb.collection('platform_posts').where('socialAccountId', '==', accId).get();
        if (!vpSnap.empty || !ppSnap.empty) {
          const cleanupBatch = adminDb.batch();
          vpSnap.docs.forEach(doc => cleanupBatch.delete(doc.ref));
          ppSnap.docs.forEach(doc => cleanupBatch.delete(doc.ref));
          await cleanupBatch.commit();
        }
      }
    }

    // Update workspace settings
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.pinterest': false,
      'settings.selectedSocialAccounts.pinterest': admin.firestore.FieldValue.delete(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error disconnecting Pinterest:', error);
    return NextResponse.json(
      { error: 'Failed to disconnect' },
      { status: 500 }
    );
  }
}

