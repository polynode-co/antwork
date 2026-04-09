import { NextRequest, NextResponse } from 'next/server';
import { adminDb, admin } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

export async function GET(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) return authResult;

    const { workspaceId } = params;

    const snapshot = await adminDb
      .collection('workspaces')
      .doc(workspaceId)
      .collection('contacts')
      .orderBy('usageCount', 'desc')
      .limit(200)
      .get();

    const contacts = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      lastUsedAt: doc.data()?.lastUsedAt?.toDate?.()?.toISOString() || null,
      createdAt: doc.data()?.createdAt?.toDate?.()?.toISOString() || null,
    }));

    return NextResponse.json({ contacts });
  } catch (error) {
    console.error('Error fetching contacts:', error);
    return NextResponse.json({ error: 'Failed to fetch contacts' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) return authResult;

    const { workspaceId } = params;
    const body = await request.json();
    const { displayName, handles, source } = body;

    if (!displayName || typeof displayName !== 'string') {
      return NextResponse.json({ error: 'displayName is required' }, { status: 400 });
    }

    // Check for existing contact with same displayName (case-insensitive upsert)
    const existing = await adminDb
      .collection('workspaces')
      .doc(workspaceId)
      .collection('contacts')
      .where('displayName', '==', displayName)
      .limit(1)
      .get();

    if (!existing.empty) {
      // Update existing contact
      const docRef = existing.docs[0].ref;
      const updateData: Record<string, unknown> = {
        lastUsedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      if (handles) updateData.handles = handles;
      if (source === 'history') {
        updateData.usageCount = admin.firestore.FieldValue.increment(1);
      }
      await docRef.update(updateData);
      return NextResponse.json({ success: true, id: existing.docs[0].id, updated: true });
    }

    // Create new contact
    const docData = {
      displayName,
      handles: handles || {},
      source: source || 'manual',
      usageCount: 1,
      lastUsedAt: admin.firestore.FieldValue.serverTimestamp(),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    const docRef = await adminDb
      .collection('workspaces')
      .doc(workspaceId)
      .collection('contacts')
      .add(docData);

    return NextResponse.json({ success: true, id: docRef.id });
  } catch (error) {
    console.error('Error creating contact:', error);
    return NextResponse.json({ error: 'Failed to create contact' }, { status: 500 });
  }
}
