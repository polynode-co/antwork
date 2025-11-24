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

    // Check if platform optimization is enabled and trigger guidelines generation
    const campaignDoc = await adminDb.collection('campaigns').doc(campaignId).get();
    if (campaignDoc.exists) {
      const campaignData = campaignDoc.data();
      if (campaignData?.settings?.optimizeByPlatform) {
        // Trigger platform guidelines generation asynchronously
        // Don't wait for it to complete - let it run in the background
        const port = process.env.PORT || '3000';
        const baseUrl = `http://localhost:${port}`;
        
        fetch(`${baseUrl}/api/campaigns/${campaignId}/generate-platform-guidelines`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
        }).catch(error => {
          console.error('Failed to trigger platform guidelines generation:', error);
          // Don't fail the approval if guidelines generation fails
        });
      }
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




