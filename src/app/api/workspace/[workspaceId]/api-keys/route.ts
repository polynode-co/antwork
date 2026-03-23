import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import * as crypto from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';

export const dynamic = 'force-dynamic';

const API_KEYS_COLLECTION = 'api_keys';

function hashKey(apiKey: string): string {
  return crypto.createHash('sha256').update(apiKey).digest('hex');
}

async function verifyWorkspaceMember(
  req: NextRequest,
  workspaceId: string
): Promise<{ userId: string } | NextResponse> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const token = authHeader.split('Bearer ')[1];
  let userId: string;
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    userId = decoded.uid;
  } catch {
    return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
  }

  const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
  if (!workspaceDoc.exists) {
    return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
  }

  const data = workspaceDoc.data();
  if (!data?.members?.includes(userId)) {
    return NextResponse.json({ error: 'Access denied' }, { status: 403 });
  }

  // Only owners and admins can manage API keys
  const memberDetail = data.memberDetails?.find(
    (m: { id: string; role: string }) => m.id === userId
  );
  if (memberDetail && memberDetail.role === 'member') {
    return NextResponse.json(
      { error: 'Only workspace owners and admins can manage API keys' },
      { status: 403 }
    );
  }

  return { userId };
}

/**
 * GET /api/workspace/[workspaceId]/api-keys
 * List all API keys for this workspace (metadata only, no plaintext keys).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const workspaceId = params.workspaceId;
    const auth = await verifyWorkspaceMember(req, workspaceId);
    if (auth instanceof NextResponse) return auth;

    const snapshot = await adminDb
      .collection(API_KEYS_COLLECTION)
      .where('workspaceId', '==', workspaceId)
      .get();

    const keys = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        label: data.label || '',
        scopes: data.scopes || [],
        createdAt: data.createdAt?.toDate?.()?.toISOString() || null,
        createdBy: data.userId || '',
      };
    });

    return NextResponse.json({ keys });
  } catch (error) {
    console.error('[api-keys] GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * POST /api/workspace/[workspaceId]/api-keys
 * Create a new API key. Returns the plaintext key (shown once).
 *
 * Body: { label?: string, scopes?: string[] }
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const workspaceId = params.workspaceId;
    const auth = await verifyWorkspaceMember(req, workspaceId);
    if (auth instanceof NextResponse) return auth;

    const body = await req.json().catch(() => ({}));
    const label = body.label || '';
    const scopes = body.scopes || ['read', 'write'];

    // Limit: max 5 API keys per workspace
    const existing = await adminDb
      .collection(API_KEYS_COLLECTION)
      .where('workspaceId', '==', workspaceId)
      .count()
      .get();

    if (existing.data().count >= 5) {
      return NextResponse.json(
        { error: 'Maximum of 5 API keys per workspace' },
        { status: 400 }
      );
    }

    // Generate key
    const rawKey = `antwork_${crypto.randomBytes(32).toString('base64url')}`;
    const keyHash = hashKey(rawKey);

    await adminDb.collection(API_KEYS_COLLECTION).doc(keyHash).set({
      workspaceId,
      userId: auth.userId,
      label,
      scopes,
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      key: rawKey,
      id: keyHash,
      label,
      scopes,
      message: 'Save this key — it cannot be retrieved later.',
    });
  } catch (error) {
    console.error('[api-keys] POST error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * DELETE /api/workspace/[workspaceId]/api-keys
 * Revoke an API key.
 *
 * Body: { keyId: string }
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const workspaceId = params.workspaceId;
    const auth = await verifyWorkspaceMember(req, workspaceId);
    if (auth instanceof NextResponse) return auth;

    const body = await req.json().catch(() => ({}));
    const keyId = body.keyId;

    if (!keyId) {
      return NextResponse.json({ error: 'keyId is required' }, { status: 400 });
    }

    // Verify the key belongs to this workspace
    const keyDoc = await adminDb.collection(API_KEYS_COLLECTION).doc(keyId).get();
    if (!keyDoc.exists || keyDoc.data()?.workspaceId !== workspaceId) {
      return NextResponse.json({ error: 'API key not found' }, { status: 404 });
    }

    await adminDb.collection(API_KEYS_COLLECTION).doc(keyId).delete();

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[api-keys] DELETE error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
