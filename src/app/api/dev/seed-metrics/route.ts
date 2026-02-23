// Temporary dev-only route to seed test metrics data. Delete after testing.
import { NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Not available in production' }, { status: 403 });
  }

  const db = getAdminDb();
  const postId = 'Ex4mplePostDocId0006';

  await db.collection('posts').doc(postId).update({
    'platformMetrics.instagram': {
      metrics: {
        likes: 127,
        comments: 14,
        shares: 8,
        impressions: 3420,
        saves: 23,
        reach: 2180,
      },
      fetchedAt: admin.firestore.FieldValue.serverTimestamp(),
      platformPostId: '17800000000000000',
    },
    metricsUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  return NextResponse.json({ success: true, postId });
}
