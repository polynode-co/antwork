import { NextRequest, NextResponse } from 'next/server';
import { FacebookDataDeletionService } from '@/services/facebook-data-deletion-service';

export const dynamic = 'force-dynamic';

/**
 * API endpoint to check data deletion request status
 * Used by the status page to show users their deletion progress
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const confirmationCode = searchParams.get('id');

    if (!confirmationCode) {
      return NextResponse.json(
        { error: 'Missing confirmation code' },
        { status: 400 }
      );
    }

    const deletionRequest = await FacebookDataDeletionService.getDeletionStatus(confirmationCode);

    if (!deletionRequest) {
      return NextResponse.json(
        { error: 'Deletion request not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      confirmationCode: deletionRequest.confirmationCode,
      status: deletionRequest.status,
      requestedAt: deletionRequest.requestedAt,
      facebookUserId: deletionRequest.facebookUserId
    });

  } catch (error) {
    console.error('Error fetching deletion status:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}


