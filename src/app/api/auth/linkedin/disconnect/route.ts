import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, query, where, getDocs, deleteDoc, doc, updateDoc } from 'firebase/firestore';

export async function POST(request: NextRequest) {
  try {
    const { userId, projectId } = await request.json();

    if (!userId || !projectId) {
      return NextResponse.json(
        { error: 'Missing userId or projectId' },
        { status: 400 }
      );
    }

    // Find and delete LinkedIn account
    const accountsRef = collection(db, 'social_accounts');
    const q = query(
      accountsRef,
      where('ownerId', '==', userId),
      where('platform', '==', 'linkedin')
    );
    const snapshot = await getDocs(q);

    if (!snapshot.empty) {
      // Delete all LinkedIn accounts for this user
      const deletePromises = snapshot.docs.map(doc => 
        deleteDoc(doc.ref)
      );
      await Promise.all(deletePromises);
    }

    // Update project settings
    const projectRef = doc(db, 'projects', projectId);
    await updateDoc(projectRef, {
      'settings.socialMediaConnections.linkedin': false,
      updatedAt: new Date(),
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
