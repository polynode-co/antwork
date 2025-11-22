import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';

const adminDb = getAdminDb();

export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    const campaignId = params.campaignId;
    
    if (!campaignId) {
      return NextResponse.json(
        { error: 'Campaign ID is required' },
        { status: 400 }
      );
    }

    // Mark plan as approved
    await adminDb.collection('campaign_plans').doc(campaignId).update({
      planApprovedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      success: true,
      message: 'Plan marked as approved',
    });
  } catch (error) {
    console.error('Error approving plan:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to approve plan' },
      { status: 500 }
    );
  }
}




