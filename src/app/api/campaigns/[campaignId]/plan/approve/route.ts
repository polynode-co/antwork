import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

const adminDb = getAdminDb();

export async function POST(
  request: NextRequest,
  { params }: { params: { campaignId: string } }
) {
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    // authenticatedUserId available for ownership verification if needed

    const campaignId = params.campaignId;
    
    if (!campaignId) {
      return NextResponse.json(
        { error: 'Campaign ID is required' },
        { status: 400 }
      );
    }

    // Check if plan exists and is already approved
    const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
    
    if (!planDoc.exists) {
      return NextResponse.json(
        { error: 'Campaign plan not found' },
        { status: 404 }
      );
    }
    
    const planData = planDoc.data();
    
    // If already approved, return success (idempotent)
    if (planData?.planApprovedAt) {
      return NextResponse.json({
        success: true,
        message: 'Plan is already approved',
        planApprovedAt: planData.planApprovedAt.toDate ? planData.planApprovedAt.toDate().toISOString() : planData.planApprovedAt,
      });
    }

    // Mark plan as approved
    await adminDb.collection('campaign_plans').doc(campaignId).update({
      planApprovedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // Update campaign description with AI-generated description from the plan
    const planDescription = planData?.plan?.description;
    if (planDescription && typeof planDescription === 'string' && planDescription.trim()) {
      await adminDb.collection('campaigns').doc(campaignId).update({
        description: planDescription.trim(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }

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




