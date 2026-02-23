import { NextRequest, NextResponse } from 'next/server'
import { getAdminDb, admin } from '@/lib/firebase-admin'
import { verifyAuthAndSubscription } from '@/lib/api-auth'

const adminDb = getAdminDb()

export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request)
    if (authResult instanceof NextResponse) {
      return authResult
    }
    const authenticatedUserId = authResult.userId

    const { workspaceId } = await request.json()

    // Use authenticated user ID
    const userId = authenticatedUserId

    if (!workspaceId) {
      return NextResponse.json({ error: 'Missing workspaceId' }, { status: 400 })
    }

    // Find all X accounts for this workspace
    const accountsRef = adminDb.collection('social_accounts')
    const snapshot = await accountsRef
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'x')
      .get()

    // Best-effort: try to invalidate tokens (if app-only bearer available). Optional.
    // Skipping direct revocation here to avoid storing app bearer; users can revoke via X settings.

    if (!snapshot.empty) {
      // Collect account IDs for voice profile cleanup
      const accountIds = snapshot.docs.map(doc => doc.id);

      const batch = adminDb.batch()
      snapshot.docs.forEach((docSnap) => {
        batch.delete(docSnap.ref)
      })
      await batch.commit()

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

    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.x': false,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error disconnecting X:', error)
    return NextResponse.json({ error: 'Failed to disconnect' }, { status: 500 })
  }
}


