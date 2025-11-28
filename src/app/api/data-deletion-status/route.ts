import { NextRequest, NextResponse } from 'next/server';
import { FacebookDataDeletionService } from '@/services/facebook-data-deletion-service';

/**
 * Data Deletion Status API
 * 
 * Provides status information for data deletion requests.
 * Used by the status page to display deletion progress to users.
 */

// Force dynamic rendering since this route uses searchParams
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const confirmationCode = searchParams.get('id');

    if (!confirmationCode) {
      return NextResponse.json(
        { error: 'Missing confirmation code' },
        { status: 400 }
      );
    }

    const deletionStatus = await FacebookDataDeletionService.getDeletionStatus(confirmationCode);

    if (!deletionStatus) {
      return NextResponse.json(
        { error: 'Deletion request not found' },
        { status: 404 }
      );
    }

    // Return status information (excluding sensitive user data)
    return NextResponse.json({
      confirmationCode: deletionStatus.confirmationCode,
      status: deletionStatus.status,
      requestedAt: deletionStatus.requestedAt,
      platform: deletionStatus.platform
    });

  } catch (error) {
    console.error('Error fetching deletion status:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

