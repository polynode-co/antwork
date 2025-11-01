import { NextRequest, NextResponse } from 'next/server'
import { getAdminDb, admin } from '@/lib/firebase-admin'

const adminDb = getAdminDb()

export async function POST(request: NextRequest) {
  try {
    const { userId, workspaceId } = await request.json()
    if (!userId || !workspaceId) {
      return NextResponse.json({ error: 'Missing userId or workspaceId' }, { status: 400 })
    }

    // Find all Discord accounts for this workspace
    const accountsRef = adminDb.collection('social_accounts')
    const snapshot = await accountsRef
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'discord')
      .get()

    // Best-effort: try to revoke tokens via Discord API
    for (const doc of snapshot.docs) {
      const account = doc.data()
      if (account.accessToken) {
        try {
          await fetch('https://discord.com/api/oauth2/token/revoke', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({
              token: account.accessToken,
              client_id: process.env.DISCORD_CLIENT_ID || '',
              client_secret: process.env.DISCORD_CLIENT_SECRET || '',
            }),
          })
        } catch (err) {
          console.error('Error revoking Discord token:', err)
          // Continue even if revocation fails
        }
      }
    }

    if (!snapshot.empty) {
      const batch = adminDb.batch()
      snapshot.docs.forEach((docSnap) => {
        batch.delete(docSnap.ref)
      })
      await batch.commit()
    }

    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.discord': false,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error disconnecting Discord:', error)
    return NextResponse.json({ error: 'Failed to disconnect' }, { status: 500 })
  }
}

