import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import * as crypto from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';

export const dynamic = 'force-dynamic';

const API_KEYS_COLLECTION = 'api_keys';

function hashKey(apiKey: string): string {
  return crypto.createHash('sha256').update(apiKey).digest('hex');
}

async function verifyUser(req: NextRequest): Promise<{ userId: string } | NextResponse> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return { userId: decoded.uid };
  } catch {
    return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
  }
}

/**
 * GET /api/workspace/[workspaceId]/api-keys
 * List all API keys for the authenticated user (metadata only, no plaintext keys).
 * The workspaceId param is kept for route compatibility but keys are user-scoped.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const auth = await verifyUser(req);
    if (auth instanceof NextResponse) return auth;

    const snapshot = await adminDb
      .collection(API_KEYS_COLLECTION)
      .where('userId', '==', auth.userId)
      .get();

    const keys = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        label: data.label || '',
        scopes: data.scopes || [],
        createdAt: data.createdAt?.toDate?.()?.toISOString() || null,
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
 * Create a new user-scoped API key. Returns the plaintext key (shown once).
 *
 * Body: { label?: string, scopes?: string[] }
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const auth = await verifyUser(req);
    if (auth instanceof NextResponse) return auth;

    const body = await req.json().catch(() => ({}));
    const label = body.label || '';
    const scopes = body.scopes || ['read', 'write'];

    // Limit: max 5 API keys per user
    const existing = await adminDb
      .collection(API_KEYS_COLLECTION)
      .where('userId', '==', auth.userId)
      .count()
      .get();

    if (existing.data().count >= 5) {
      return NextResponse.json(
        { error: 'Maximum of 5 API keys per account' },
        { status: 400 }
      );
    }

    // Generate key
    const rawKey = `antwork_${crypto.randomBytes(32).toString('base64url')}`;
    const keyHash = hashKey(rawKey);

    await adminDb.collection(API_KEYS_COLLECTION).doc(keyHash).set({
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
    const auth = await verifyUser(req);
    if (auth instanceof NextResponse) return auth;

    const body = await req.json().catch(() => ({}));
    const keyId = body.keyId;

    if (!keyId) {
      return NextResponse.json({ error: 'keyId is required' }, { status: 400 });
    }

    // Verify the key belongs to this user
    const keyDoc = await adminDb.collection(API_KEYS_COLLECTION).doc(keyId).get();
    if (!keyDoc.exists || keyDoc.data()?.userId !== auth.userId) {
      return NextResponse.json({ error: 'API key not found' }, { status: 404 });
    }

    await adminDb.collection(API_KEYS_COLLECTION).doc(keyId).delete();

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[api-keys] DELETE error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
