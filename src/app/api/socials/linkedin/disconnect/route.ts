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

    // Find and delete LinkedIn accounts for this workspace
    const snapshot = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'linkedin')
      .get();

    if (!snapshot.empty) {
      // Revoke tokens with LinkedIn before deleting from our database
      const revokePromises = snapshot.docs.map(async (docSnap) => {
        const accountData = docSnap.data();
        const accessToken = accountData.accessToken;
        const refreshToken = accountData.refreshToken;
        
        if (accessToken) {
          try {
            await fetch('https://www.linkedin.com/oauth/v2/revoke', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: new URLSearchParams({
                token: accessToken,
                client_id: process.env.LINKEDIN_CLIENT_ID || '',
                client_secret: process.env.LINKEDIN_CLIENT_SECRET || '',
              }),
            });
          } catch (error) {
            console.error('Failed to revoke LinkedIn access token:', error);
          }
        }
        
        if (refreshToken) {
          try {
            await fetch('https://www.linkedin.com/oauth/v2/revoke', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: new URLSearchParams({
                token: refreshToken,
                client_id: process.env.LINKEDIN_CLIENT_ID || '',
                client_secret: process.env.LINKEDIN_CLIENT_SECRET || '',
              }),
            });
          } catch (error) {
            console.error('Failed to revoke LinkedIn refresh token:', error);
          }
        }
      });

      await Promise.all(revokePromises);

      // Collect account IDs for voice profile cleanup
      const accountIds = snapshot.docs.map(doc => doc.id);

      // Delete all LinkedIn accounts for this user using batch
      const batch = adminDb.batch();
      snapshot.docs.forEach((docSnap) => {
        batch.delete(docSnap.ref);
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
