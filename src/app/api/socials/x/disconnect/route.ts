import { NextRequest, NextResponse } from 'next/server'
import { getAdminDb, admin } from '@/lib/firebase-admin'

const adminDb = getAdminDb()

export async function POST(request: NextRequest) {
  try {
    const { userId, workspaceId } = await request.json()
    if (!userId || !workspaceId) {
      return NextResponse.json({ error: 'Missing userId or workspaceId' }, { status: 400 })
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
      const batch = adminDb.batch()
      snapshot.docs.forEach((docSnap) => {
        batch.delete(docSnap.ref)
      })
      await batch.commit()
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


