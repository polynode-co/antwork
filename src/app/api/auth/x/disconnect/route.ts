import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs, deleteDoc, doc, updateDoc } from 'firebase/firestore'

export async function POST(request: NextRequest) {
  try {
    const { userId, projectId } = await request.json()
    if (!userId || !projectId) {
      return NextResponse.json({ error: 'Missing userId or projectId' }, { status: 400 })
    }

    // Find all X accounts for this user
    const accountsRef = collection(db, 'social_accounts')
    const q = query(accountsRef, where('ownerId', '==', userId), where('platform', '==', 'twitter'))
    const snapshot = await getDocs(q)

    // Best-effort: try to invalidate tokens (if app-only bearer available). Optional.
    // Skipping direct revocation here to avoid storing app bearer; users can revoke via X settings.

    if (!snapshot.empty) {
      await Promise.all(snapshot.docs.map((d) => deleteDoc(d.ref)))
    }

    await updateDoc(doc(db, 'projects', projectId), {
      'settings.socialMediaConnections.twitter': false,
      updatedAt: new Date(),
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error disconnecting X:', error)
    return NextResponse.json({ error: 'Failed to disconnect' }, { status: 500 })
  }
}


